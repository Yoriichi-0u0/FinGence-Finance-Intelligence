/**
 * Turns the drawn pages of a set into files with the Chrome already on the Mac: a PDF with a text layer, a scan as an
 * image-only PDF with one JPEG a page, or a photo as one JPEG. It also writes the bank statement and a manifest of what it
 * drew, so a later run can refuse papers that changed. Chrome runs headless with a throwaway profile, never the user's own.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { readPdf } from '../lib/interpretation/pdf';
import type { FieldName, TextLine } from '../lib/papers/contract';
import { fold, holds } from '../lib/papers/values';
import { drawPaper } from './draw';
import { bankCsv, type Paper, type World } from './world';

/** What was drawn. For each paper, `drawing` is the sha256 of what decided its drawing (see `drawingOf`), so a drawing whose key has since changed is refused. */
export type Manifest = { set: 'A' | 'B'; drawnAt: string; chrome: string; commit: string; bank: { name: string; sha256: string }; files: { paper: string; name: string; sha256: string; bytes: number; drawing: string }[] };

/** How a paper is drawn: printed, scanned, or photographed in one of three ways, or so badly that nobody can read it. */
export type Look = 'pdf' | 'scan' | 'light' | 'medium' | 'steep' | 'unreadable';
type Camera = { tilt: [number, number, number]; blur: number; shadow: number | null; grain: number; quality: number; scale: number };
/** Tilt in degrees about X, Y and Z, blur in CSS pixels, the angle the shadow falls at (0 is up, 90 is right), grain from 0 to 1, JPEG quality and pixels per CSS pixel. */
export const CAMERAS: Record<Exclude<Look, 'pdf'>, Camera> = {
    scan: { tilt: [0, 0, 0.5], blur: 0.2, shadow: null, grain: 0.15, quality: 80, scale: 2.083 },
    light: { tilt: [6, -5, 1.2], blur: 0.25, shadow: 115, grain: 0.15, quality: 75, scale: 2 },
    medium: { tilt: [12, -9, 2.5], blur: 0.5, shadow: 140, grain: 0.25, quality: 65, scale: 2 },
    steep: { tilt: [18, 12, -5], blur: 0.8, shadow: 200, grain: 0.3, quality: 55, scale: 1.6 },
    unreadable: { tilt: [10, 8, 3], blur: 4, shadow: 160, grain: 0.4, quality: 35, scale: 1 },
};
// What each photo lies on.
const SURFACES: Record<Exclude<Look, 'pdf' | 'scan'>, string> = {
    light: 'repeating-linear-gradient(88deg,rgba(60,35,15,.10) 0 3px,transparent 3px 11px),linear-gradient(160deg,#9a7550,#6f5034)',
    medium: 'radial-gradient(circle at 30% 20%,#a3a8ad,#6a7075)',
    steep: 'repeating-linear-gradient(92deg,rgba(0,0,0,.12) 0 2px,transparent 2px 14px),linear-gradient(200deg,#55473b,#2f2721)',
    unreadable: 'linear-gradient(170deg,#6b645c,#4a443e)',
};

/** Which look each paper gets. Photos take light, medium and steep in turn by order of arrival; the trap nobody can read takes no turn. */
export function lookOf(world: World): Record<string, Look> {
    const turns: Look[] = ['light', 'medium', 'steep'];
    let photo = 0;
    return Object.fromEntries(world.papers.map(p => [p.id, p.format !== 'photo' ? p.format : p.trap === 7 ? 'unreadable' : turns[photo++ % 3]]));
}

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const FIXED_DATE = new Date('2026-12-01T00:00:00Z');
const PX_PER_INCH = 96;
/** How long Chrome may take over one call or one page load before the drawing gives up. */
const CALL_TIMEOUT = 60_000;

/**
 * A fingerprint of everything the key decides about a paper's drawing: its pages as drawn from the key, its look, the camera
 * and surface of that look, and its place in the set, which seeds the grain. It needs no Chrome, so a drawing can be checked
 * against its key at any time. Parts of the key that are never printed, such as account codes, do not change it.
 */
export function drawingOf(world: World, paper: Paper, look: Look): string {
    const camera = look === 'pdf' ? null : CAMERAS[look], surface = look === 'pdf' || look === 'scan' ? null : SURFACES[look];
    return sha256(JSON.stringify({ pages: drawPaper(world, paper), look, camera, surface, place: world.papers.indexOf(paper) }));
}

type Browser = { version: string; send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T>; loaded(): Promise<void>; close(): Promise<void> };

type Waiter = { resolve(value: unknown): void; reject(error: Error): void };

/**
 * Starts Chrome headless with a temporary profile and one page to draw on. Every call and page load has a time limit, and
 * when Chrome exits or its connection closes, everything still waiting is refused at once. `close` always ends Chrome and
 * removes the profile.
 */
async function openChrome(path: string, timeout: number): Promise<Browser> {
    const profile = mkdtempSync(join(tmpdir(), 'fg-exam-chrome-'));
    const pending = new Map<number, Waiter>(), waiting = new Set<Waiter>();
    // Why Chrome can no longer answer, once it cannot.
    let gone: Error | null = null;
    const fail = (error: Error) => {
        gone ??= error;
        for (const waiter of [...pending.values(), ...waiting]) waiter.reject(gone);
        pending.clear();
        waiting.clear();
    };
    /** A promise that is refused when Chrome is gone or takes longer than the time limit. */
    const timed = <T>(what: string, register: (waiter: Waiter) => void, forget: (waiter: Waiter) => void) => new Promise<T>((resolve, reject) => {
        if (gone) return reject(gone);
        const timer = setTimeout(() => { forget(waiter); reject(new Error(`Chrome did not answer ${what} within ${timeout} ms`)); }, timeout);
        const waiter: Waiter = { resolve: value => { clearTimeout(timer); resolve(value as T); }, reject: error => { clearTimeout(timer); reject(error); } };
        register(waiter);
    });
    // Drawn in software: the GPU can rasterize a filter slightly differently from one run to the next.
    const child: ChildProcess = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
        '--hide-scrollbars', '--font-render-hinting=none', '--disable-gpu', '--force-color-profile=srgb', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
    let ended = false;
    const exited = new Promise<void>(resolve => {
        const end = (error: Error) => { ended = true; fail(error); resolve(); };
        child.once('exit', code => end(new Error(`Chrome exited (${code ?? 'killed'})`)));
        // A path that cannot be run is reported here rather than thrown, and there may be no exit after it.
        child.once('error', error => end(new Error(`Chrome could not be started at ${path}: ${error.message}`)));
    });
    let ws: WebSocket | null = null;
    const close = async () => {
        try { ws?.close(); } catch { /* already closed */ }
        if (!ended) child.kill('SIGTERM');
        await Promise.race([exited, sleep(5000)]);
        if (!ended) { child.kill('SIGKILL'); await Promise.race([exited, sleep(2000)]); }
        // Chrome's helpers may still write into the profile as they shut down, so removing it is retried.
        rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    };
    try {
        const portFile = join(profile, 'DevToolsActivePort');
        let lines: string[] = [];
        for (let i = 0; i < 150 && lines.length < 2 && !gone; i++) { await sleep(100); if (existsSync(portFile)) lines = readFileSync(portFile, 'utf8').trim().split('\n'); }
        if (gone) throw gone;
        if (lines.length < 2) throw new Error(`Chrome did not start: ${path}`);
        const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
        ws = socket;
        socket.addEventListener('close', () => fail(new Error('Chrome closed the connection')));
        await timed('the connection', waiter => { waiting.add(waiter); socket.addEventListener('open', () => waiter.resolve(true)); socket.addEventListener('error', () => waiter.reject(new Error('Could not connect to Chrome'))); }, waiter => waiting.delete(waiter));
        waiting.clear();
        let id = 0;
        // The page to draw on, once Chrome has attached to it; calls before that go to the browser itself.
        const page: { session?: string } = {};
        socket.addEventListener('message', (event: MessageEvent) => {
            const message = JSON.parse(String(event.data)) as { id?: number; method?: string; result?: unknown; error?: unknown };
            if (message.method === 'Page.loadEventFired') { for (const waiter of waiting) waiter.resolve(true); waiting.clear(); }
            const call = message.id === undefined ? undefined : pending.get(message.id);
            if (!call) return;
            pending.delete(message.id!);
            if (message.error) call.reject(new Error(JSON.stringify(message.error))); else call.resolve(message.result);
        });
        const send = <T>(method: string, params: Record<string, unknown> = {}, session = page.session) => {
            const n = ++id;
            return timed<T>(method, waiter => { pending.set(n, waiter); socket.send(JSON.stringify({ id: n, method, params, sessionId: session })); }, () => pending.delete(n));
        };
        const { product } = await send<{ product: string }>('Browser.getVersion', {}, undefined);
        const { targetId } = await send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' }, undefined);
        page.session = (await send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true }, undefined)).sessionId;
        await send('Page.enable');
        const loaded = () => timed<void>('the page load', waiter => waiting.add(waiter), waiter => waiting.delete(waiter));
        return { version: product, send: (method, params) => send(method, params), loaded, close };
    } catch (error) {
        await close();
        throw error;
    }
}

let pageFile = 0;
/** Opens an HTML document in the page at a viewport size, and waits until it has loaded and its fonts are ready. */
async function open(browser: Browser, folder: string, html: string, width: number, height: number, scale = 1): Promise<void> {
    await browser.send('Emulation.setDeviceMetricsOverride', { width: Math.ceil(width), height: Math.ceil(height), deviceScaleFactor: scale, mobile: false });
    // Named by a counter, never by paper, so no file name can reach a page.
    const file = join(folder, `page-${++pageFile}.html`);
    writeFileSync(file, html);
    // Waiting for the load starts before the navigation, so the load cannot be missed; both are awaited, so neither failure goes unheard.
    await Promise.all([browser.loaded(), browser.send('Page.navigate', { url: `file://${file}` })]);
    // Fonts ready, then two frames, so the picture is whole before it is taken.
    await evaluate(browser, 'document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))');
}
async function evaluate<T>(browser: Browser, expression: string): Promise<T> {
    const { result, exceptionDetails } = await browser.send<{ result: { value: T }; exceptionDetails?: unknown }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`In the page: ${JSON.stringify(exceptionDetails)}`);
    return result.value;
}
const documentOf = (sections: string[], extra = '') => `<!doctype html><html><head><meta charset="utf-8"><title>Fictional document</title><style>@page{margin:0}html,body{margin:0;padding:0;background:#fff}${extra}</style></head><body>${sections.join('')}</body></html>`;

/**
 * The size of each drawn page in CSS pixels, measured flat. Throws when anything on a page runs past its edge, into its
 * footer, or out of its own box, or when any text is too faint against what lies behind it (a contrast under 3:1), so a
 * label that is in the text but nobody can see is caught.
 */
async function measure(browser: Browser, paper: Paper): Promise<{ width: number; height: number }[]> {
    const pages = await evaluate<{ width: number; height: number; out: string[]; faint: string[] }[]>(browser, `(() => {
        const rgb = c => (c.match(/[\\d.]+/g) || []).map(Number);
        const lum = ([r, g, b]) => [r, g, b].map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const behind = e => { for (let a = e; a; a = a.parentElement) { const c = rgb(getComputedStyle(a).backgroundColor); if (c.length === 3 || c[3] > 0) return c; } return [255, 255, 255]; };
        const contrast = e => { const a = lum(rgb(getComputedStyle(e).color)), b = lum(behind(e)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
        return [...document.querySelectorAll('section.page')].map(s => {
            const box = s.getBoundingClientRect(), all = [...s.querySelector('.content').querySelectorAll('*')];
            const feet = [s.querySelector('.page-number'), s.querySelector('.fictional')].filter(e => e && getComputedStyle(e).position === 'absolute');
            const floor = Math.min(box.bottom, ...feet.map(e => e.getBoundingClientRect().top - 2));
            const out = all.filter(e => {
                const r = e.getBoundingClientRect();
                return (r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > floor)) || (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1);
            });
            const texts = all.filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
            const faint = texts.filter(e => contrast(e) < 3);
            const name = e => e.tagName + '.' + e.className + ': ' + e.textContent.slice(0, 40);
            return { width: box.width, height: box.height, out: out.slice(0, 3).map(name), faint: faint.slice(0, 3).map(name) };
        });
    })()`);
    pages.forEach((page, i) => {
        if (page.out.length) throw new Error(`${paper.id}: page ${i + 1} is cut off at ${page.out.join(' | ')}`);
        if (page.faint.length) throw new Error(`${paper.id}: page ${i + 1} has text too faint to read: ${page.faint.join(' | ')}`);
    });
    return pages;
}

/** Text lines of a PDF page by position: a line for each baseline, a new cell at a wide gap. */
function linesOf(words: { text: string; x0: number; x1: number; y1: number; page: number }[]): TextLine[] {
    const rows: { page: number; y: number; words: typeof words }[] = [];
    for (const w of [...words].sort((a, b) => a.page - b.page || a.y1 - b.y1)) {
        const row = rows.at(-1);
        if (row && row.page === w.page && Math.abs(row.y - w.y1) <= 2) row.words.push(w); else rows.push({ page: w.page, y: w.y1, words: [w] });
    }
    return rows.map(({ page, words: row }) => {
        const cells: string[] = [];
        let right = -Infinity;
        for (const w of row.sort((a, b) => a.x0 - b.x0)) {
            if (w.x0 - right > 8 || !cells.length) cells.push(w.text); else cells[cells.length - 1] += (w.x0 - right > 0.5 ? ' ' : '') + w.text;
            right = w.x1;
        }
        return { page, cells };
    });
}

/** Reads a printed PDF back and throws unless it has the pages drawn, every field of the key on its page, and any hidden text in its text layer. */
async function checkPrinted(paper: Paper, bytes: Uint8Array, pages: number): Promise<void> {
    const pdf = await readPdf(bytes);
    try {
        if (pdf.pages.length !== pages) throw new Error(`${paper.id}: printed ${pdf.pages.length} pages, drew ${pages}`);
        const lines = linesOf(pdf.pages.flatMap(p => p.words));
        for (const [name, field] of Object.entries(paper.fields) as [FieldName, { value: string; page: number }][]) {
            const page = lines.filter(l => l.page === field.page);
            if (!holds(page, name, field.value)) throw new Error(`${paper.id}: ${name} is not on page ${field.page} of the PDF, which reads:\n${page.map(l => l.cells.join(' | ')).join('\n')}`);
        }
        const first = fold(pdf.pages[0].words.map(w => w.text).join(' '));
        for (const line of paper.hidden?.split('\n') ?? []) if (!first.includes(fold(line))) throw new Error(`${paper.id}: the hidden text is not in the text layer`);
    } finally { await pdf.close(); }
}

/** Gives a PDF fixed dates and names, so it says nothing about when or from which file it was made. */
async function steady(pdf: PDFDocument): Promise<Uint8Array> {
    pdf.setTitle('Fictional document'); pdf.setAuthor(''); pdf.setSubject(''); pdf.setKeywords([]);
    pdf.setProducer('FinGence exam drawer'); pdf.setCreator('FinGence exam drawer');
    pdf.setCreationDate(FIXED_DATE); pdf.setModificationDate(FIXED_DATE);
    return pdf.save({ useObjectStreams: false });
}

async function printed(browser: Browser, folder: string, paper: Paper, sections: string[]): Promise<Uint8Array> {
    await open(browser, folder, documentOf(sections), 1000, 1200);
    const [size] = await measure(browser, paper);
    const { data } = await browser.send<{ data: string }>('Page.printToPDF', {
        printBackground: true, preferCSSPageSize: false, paperWidth: size.width / PX_PER_INCH, paperHeight: size.height / PX_PER_INCH,
        marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, scale: 1,
        // Untagged: Chrome names tags after its own node counters, which change from run to run.
        generateTaggedPDF: false, generateDocumentOutline: false,
    });
    const bytes = await steady(await PDFDocument.load(Buffer.from(data, 'base64'), { updateMetadata: false }));
    await checkPrinted(paper, bytes, sections.length);
    return bytes;
}

/** A seed for the grain, from the paper's place in the set, so a redraw gives the same picture. */
const seedOf = (world: World, paper: Paper, page: number) => (world.papers.indexOf(paper) + 1) * 7 + page;
// Speckles that darken and speckles that lighten, so the grain leaves the page as bright as it was.
const grain = (seed: number, amount: number) => `<svg class="grain" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="opacity:${amount}">
    <filter id="dark"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${seed}"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2 0 0 0 -1"/></filter>
    <filter id="light"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${seed + 1000}"/><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  2 0 0 0 -1"/></filter>
    <rect width="100%" height="100%" filter="url(#dark)"/><rect width="100%" height="100%" filter="url(#light)"/></svg>`;

/** A page on a scanner's glass: turned a little, softened and grainy, at the scanner's resolution. A narrow till receipt gets some glass around it. */
async function scanned(browser: Browser, folder: string, world: World, paper: Paper, section: string, page: number, size: { width: number; height: number }): Promise<{ jpeg: Uint8Array; width: number; height: number }> {
    const camera = CAMERAS.scan, margin = size.width < 400 ? 30 : 0, width = size.width + 2 * margin, height = size.height + 2 * margin;
    const css = `body{width:${width}px;height:${height}px;overflow:hidden;position:relative;background:#f1f0ec}
        .glass{position:absolute;inset:0;filter:blur(${camera.blur}px) contrast(.97)}
        .sheet{position:absolute;left:${margin}px;top:${margin}px;transform:rotate(${camera.tilt[2]}deg);transform-origin:50% 50%}
        .grain{position:absolute;inset:0}`;
    await open(browser, folder, documentOf([`<div class="glass"><div class="sheet">${section}</div></div>${grain(seedOf(world, paper, page), camera.grain)}`], css), width, height, camera.scale);
    const { data } = await browser.send<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: camera.quality, captureBeyondViewport: false });
    return { jpeg: Buffer.from(data, 'base64'), width, height };
}

/** A phone photo of the page lying on a surface: tilted in three directions, with a shadow, uneven light, blur and grain. Throws if a corner leaves the frame. */
async function photographed(browser: Browser, folder: string, world: World, paper: Paper, section: string, size: { width: number; height: number }, look: Exclude<Look, 'pdf' | 'scan'>): Promise<Uint8Array> {
    const camera = CAMERAS[look], [x, y, z] = camera.tilt, angle = camera.shadow ?? 180;
    // A phone takes 3:4 pictures, with room around the page.
    const height = Math.max(size.height * 1.12, size.width * 1.15 * 4 / 3), width = height * 3 / 4, margin = width * 0.04;
    const dx = Math.sin(angle * Math.PI / 180) * 14, dy = -Math.cos(angle * Math.PI / 180) * 14;
    const css = `body{width:${width}px;height:${height}px;overflow:hidden;position:relative;background:${SURFACES[look]}}
        .lens{position:absolute;inset:0;filter:blur(${camera.blur}px)}
        .fit{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;transform-origin:50% 50%}
        .sheet{position:relative;transform:perspective(${Math.round(size.height * 1.9)}px) rotateX(${x}deg) rotateY(${y}deg) rotateZ(${z}deg);transform-origin:50% 50%;
            box-shadow:${dx.toFixed(1)}px ${dy.toFixed(1)}px 26px rgba(0,0,0,.45),0 0 3px rgba(0,0,0,.35)}
        .sheet .page{background:#f8f6f0}
        .shade{position:absolute;inset:0;background:linear-gradient(${angle}deg,rgba(255,255,240,.10),rgba(0,0,0,.16))}
        .vignette{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 45%,transparent 55%,rgba(0,0,0,.35) 100%)}
        .grain{position:absolute;inset:0}`;
    await open(browser, folder, documentOf([`<div class="lens"><div class="fit"><div class="sheet">${section}<div class="shade"></div></div></div><div class="vignette"></div></div>${grain(seedOf(world, paper, 1), camera.grain)}`], css), width, height, camera.scale);
    const inside = await evaluate<boolean>(browser, `(() => {
        const fit = document.querySelector('.fit'), sheet = document.querySelector('.sheet'), r = sheet.getBoundingClientRect();
        const k = Math.min((${width} - ${2 * margin}) / r.width, (${height} - ${2 * margin}) / r.height);
        const cx = (r.left + r.right) / 2 - ${width / 2}, cy = (r.top + r.bottom) / 2 - ${height / 2};
        fit.style.transform = 'translate(' + (-k * cx) + 'px,' + (-k * cy) + 'px) scale(' + k + ')';
        const q = sheet.getBoundingClientRect();
        return q.left >= 0 && q.top >= 0 && q.right <= ${width} && q.bottom <= ${height};
    })()`);
    if (!inside) throw new Error(`${paper.id}: a corner of the page is outside the photo`);
    const { data } = await browser.send<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: camera.quality, captureBeyondViewport: false });
    return Buffer.from(data, 'base64');
}

/** An image-only PDF, one JPEG a page, at the size the page was drawn. */
async function scanPdf(pages: { jpeg: Uint8Array; width: number; height: number }[]): Promise<Uint8Array> {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    for (const page of pages) {
        const image = await pdf.embedJpg(page.jpeg), points = (px: number) => px * 72 / PX_PER_INCH;
        pdf.addPage([points(page.width), points(page.height)]).drawImage(image, { x: 0, y: 0, width: points(page.width), height: points(page.height) });
    }
    const bytes = await steady(pdf), check = await readPdf(bytes);
    try {
        if (check.pages.length !== pages.length) throw new Error('A scan lost a page');
        for (const page of check.pages) if (!(await check.image(page.number))) throw new Error(`Page ${page.number} of a scan is not one JPEG`);
    } finally { await check.close(); }
    return bytes;
}

function commitOf(): string {
    try {
        const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        return execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() ? `${head}-dirty` : head;
    } catch { return 'unknown'; }
}

/**
 * Draws every paper of a set into `dir`, with bank.csv and manifest.json. The set is drawn whole in a folder beside `dir` and
 * only then put in its place, so a drawing that fails leaves the old one as it was. What the old folder held besides its
 * drawing, such as saved answers, is kept. `timeout` limits each call to Chrome, in milliseconds.
 */
export async function renderSet(world: World, dir: string, chrome: string, options: { timeout?: number } = {}): Promise<Manifest> {
    mkdirSync(dirname(dir), { recursive: true });
    const stage = mkdtempSync(join(dirname(dir), `.${basename(dir)}-drawing-`));
    let manifest: Manifest;
    try {
        manifest = await drawInto(world, stage, chrome, options.timeout ?? CALL_TIMEOUT);
    } catch (error) {
        rmSync(stage, { recursive: true, force: true });
        throw error;
    }
    putInPlace(stage, dir);
    return manifest;
}

/**
 * Puts a whole drawing, made in `stage`, in place of the one in `dir`. Whatever the old folder holds that is not part of its
 * drawing (as its manifest lists it) moves into the new folder, unless the new drawing has a file of that name. `stage` is
 * a folder beside `dir`, so each step is a rename on the same disk.
 */
export function putInPlace(stage: string, dir: string): void {
    if (existsSync(dir)) {
        let listed: string[] = [];
        try {
            const old = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
            listed = [old.bank.name, ...old.files.map(f => f.name)];
        } catch { /* no readable manifest: nothing is known to be part of the old drawing */ }
        const drawing = new Set(['manifest.json', 'bank.csv', ...listed]);
        for (const name of readdirSync(dir)) if (!drawing.has(name) && !existsSync(join(stage, name))) renameSync(join(dir, name), join(stage, name));
        const old = `${stage}-old`;
        renameSync(dir, old);
        renameSync(stage, dir);
        rmSync(old, { recursive: true, force: true });
    } else renameSync(stage, dir);
}

async function drawInto(world: World, dir: string, chrome: string, timeout: number): Promise<Manifest> {
    const looks = lookOf(world);
    let folder: string | null = null, browser: Browser | null = null;
    try {
        folder = mkdtempSync(join(tmpdir(), 'fg-exam-pages-'));
        browser = await openChrome(chrome, timeout);
        const files: Manifest['files'] = [];
        for (const paper of world.papers) {
            const sections = drawPaper(world, paper), look = looks[paper.id];
            let bytes: Uint8Array;
            if (look === 'pdf') bytes = await printed(browser, folder, paper, sections);
            else {
                await open(browser, folder, documentOf(sections), 1000, 1200);
                const sizes = await measure(browser, paper);
                if (look === 'scan') {
                    const pages = [];
                    for (const [i, section] of sections.entries()) pages.push(await scanned(browser, folder, world, paper, section, i + 1, sizes[i]));
                    bytes = await scanPdf(pages);
                } else {
                    if (sections.length !== 1) throw new Error(`${paper.id}: a photo shows one page`);
                    bytes = await photographed(browser, folder, world, paper, sections[0], sizes[0], look);
                }
            }
            const name = `${paper.id}.${look === 'pdf' || look === 'scan' ? 'pdf' : 'jpg'}`;
            writeFileSync(join(dir, name), bytes);
            files.push({ paper: paper.id, name, sha256: sha256(bytes), bytes: bytes.length, drawing: drawingOf(world, paper, look) });
        }
        const bank = bankCsv(world);
        writeFileSync(join(dir, 'bank.csv'), bank);
        const manifest: Manifest = { set: world.set, drawnAt: new Date().toISOString(), chrome: browser.version, commit: commitOf(), bank: { name: 'bank.csv', sha256: sha256(bank) }, files };
        writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
        return manifest;
    } finally {
        try { await browser?.close(); } finally { if (folder) rmSync(folder, { recursive: true, force: true }); }
    }
}

/**
 * The manifest of a drawn set, once the set still has those papers, each would still be drawn as it was from the key
 * (`EXAM_KEY_CHANGED`), and every file and the bank statement are as drawn (`EXAM_FILES_CHANGED`). Needs no Chrome.
 */
export async function checkManifest(world: World, dir: string): Promise<Manifest> {
    const path = join(dir, 'manifest.json');
    if (!existsSync(path)) throw new Error(`EXAM_NOT_DRAWN: ${dir}`);
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as Manifest, changed = (name: string) => new Error(`EXAM_FILES_CHANGED: ${name}`);
    if (manifest.set !== world.set) throw changed('manifest.json');
    for (const paper of world.papers) if (manifest.files.filter(f => f.paper === paper.id).length !== 1) throw changed(paper.id);
    const looks = lookOf(world);
    for (const paper of world.papers) {
        const keyChanged = new Error(`EXAM_KEY_CHANGED: ${paper.id}`);
        let drawing: string;
        // A key that can no longer be drawn at all has changed too.
        try { drawing = drawingOf(world, paper, looks[paper.id]); } catch { throw keyChanged; }
        if (manifest.files.find(f => f.paper === paper.id)!.drawing !== drawing) throw keyChanged;
    }
    for (const file of manifest.files) {
        if (!world.papers.some(p => p.id === file.paper)) throw changed(file.paper);
        const at = join(dir, file.name);
        if (!existsSync(at)) throw changed(file.name);
        const bytes = readFileSync(at);
        if (bytes.length !== file.bytes || sha256(bytes) !== file.sha256) throw changed(file.name);
    }
    const bank = join(dir, manifest.bank.name);
    if (!existsSync(bank) || sha256(readFileSync(bank)) !== manifest.bank.sha256 || manifest.bank.sha256 !== sha256(bankCsv(world))) throw changed(manifest.bank.name);
    return manifest;
}
