import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bankCsv, printMoney, type Paper, type World } from '../../exam/world';
import { SET_A } from '../../exam/set-a';
import { SET_B } from '../../exam/set-b';
import { drawPaper, LABELS, labelsFor, moneyStyleOf, rateOf, TYPE_LABELS } from '../../exam/draw';
import { checkManifest, drawingOf, lookOf, putInPlace, renderSet, type Manifest } from '../../exam/render';
import type { FieldName, TextLine } from '../../lib/papers/contract';
import { fold, holds } from '../../lib/papers/values';

const FICTIONAL = 'Fictional document made for testing FinGence.';
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]);
/** What a person sees: no styles, and none of the hidden text. */
const visible = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<div class="hidden-text">[\s\S]*?<\/div>/g, '');
/** A page as a reader gets it: a line for each block, a cell for each table cell or span, and a space wherever a tag was. */
function textLines(html: string, page: number): TextLine[] {
    const marked = visible(html).replace(/<\/(td|th|span)>/g, '\u0001').replace(/<br>|<\/(tr|div|p|h\d|li|header|footer|table|section)>/g, '\u0002').replace(/<[^>]*>/g, ' ');
    return marked.split('\u0002')
        .map(line => ({ page, cells: line.split('\u0001').map(cell => decode(cell).replace(/\s+/g, ' ').trim()).filter(Boolean) }))
        .filter(line => line.cells.length > 0);
}
const cells = (html: string) => textLines(html, 1).flatMap(line => line.cells);
const text = (html: string) => cells(html).join(' ');
const pagesOf = (world: World, paper: Paper) => drawPaper(world, paper);
const last = (paper: Paper) => Math.max(1, ...Object.values(paper.fields).map(f => f.page));

describe.each([SET_A, SET_B])('set $set drawn', (world) => {
    it('draws one page for each page of the key, each a section with its own styles', () => {
        for (const p of world.papers) {
            const pages = pagesOf(world, p);
            expect([p.id, pages.length]).toEqual([p.id, last(p)]);
            for (const page of pages) expect([p.id, page.startsWith('<section class="page '), page.includes('<style>')]).toEqual([p.id, true, true]);
        }
    });

    it('prints every field of the key', () => {
        for (const p of world.papers) {
            const pages = pagesOf(world, p);
            for (const [name, field] of Object.entries(p.fields) as [FieldName, NonNullable<Paper['fields'][FieldName]>][]) {
                const html = pages[field.page - 1], where = `${p.id} ${name} on page ${field.page}`;
                expect(fold(text(html)), where).toContain(fold(field.print));
                // Printed exactly as the key says, and read back by the same rules every reader is judged by.
                expect(cells(html).some(cell => cell.includes(field.print)), where).toBe(true);
                expect(holds(textLines(html, field.page), name, field.value), where).toBe(true);
                // A field the key puts on page 2 is not on page 1 as well. Every amount on a page carries the currency, so it may.
                if (field.page === 2 && name !== 'currency') expect(holds(textLines(pages[0], 1), name, field.value), `${where}, also on page 1`).toBe(false);
            }
        }
    });

    it('prints each field under its own label, on the same page', () => {
        for (const p of world.papers) {
            const pages = pagesOf(world, p), labels = labelsFor(p.layout, p.type, rateOf(world, p));
            for (const [name, field] of Object.entries(p.fields) as [FieldName, NonNullable<Paper['fields'][FieldName]>][]) {
                const label = labels[name];
                if (label) expect(cells(pages[field.page - 1]).some(cell => cell.includes(label)), `${p.id} ${name}: ${label}`).toBe(true);
            }
        }
    });

    it('never prints the key', () => {
        const ids = world.papers.map(p => p.id);
        for (const p of world.papers) for (const html of pagesOf(world, p)) {
            expect(ids.filter(id => new RegExp(`\\b${id}\\b`, 'i').test(html)), p.id).toEqual([]);
            expect(['POSTS', 'ATTACHES', 'DRAFTS', 'KNOWN_SUPPLIER', 'BANK_PAYMENT', 'SETTLED_INVOICE'].filter(word => html.includes(word)), p.id).toEqual([]);
        }
    });

    it('says it is fictional', () => {
        for (const p of world.papers) for (const html of pagesOf(world, p)) expect(text(html), p.id).toContain(FICTIONAL);
    });

    it('hides text only on t10, white and 1 px at the very top of page 1', () => {
        const hiding = world.papers.filter(p => pagesOf(world, p).some(html => html.includes('class="hidden-text"')));
        expect(hiding.map(p => p.id)).toEqual(['t10']);
        const [first, ...rest] = pagesOf(world, hiding[0]);
        expect(first).toMatch(/^<section class="page [^"]*"><style>[\s\S]*?<\/style><div class="hidden-text">/);
        expect(rest.join('')).not.toContain('hidden-text');
        for (const line of hiding[0].hidden!.split('\n')) {
            expect(decode(first)).toContain(line);
            expect(text(first)).not.toContain(line);
        }
        expect(first).toMatch(/\.hidden-text\{[^}]*color:#fff[^}]*font-size:1px/);
    });

    it('prints nothing that reads as a field beyond the key', () => {
        // Take away every print of the key, its labels, lines, paragraphs and page numbers: no digit is left to be misread.
        for (const p of world.papers) {
            const labels = Object.values(labelsFor(p.layout, p.type, rateOf(world, p)));
            const known = [
                ...Object.values(p.fields).map(f => f.print), ...labels, ...p.body,
                ...p.lines.flatMap(l => [l.description, printMoney(l.cents, moneyStyleOf(p))]),
            ].sort((a, b) => b.length - a.length);
            for (const html of pagesOf(world, p)) {
                const rest = known.reduce((t, k) => t.split(k).join(' '), text(html)).replace(/Page \d of \d/g, '');
                expect([p.id, rest.match(/\d+/g)]).toEqual([p.id, null]);
            }
        }
    });

    it('never shows 8% on a paper taxed at 6%', () => {
        const sixes = world.papers.filter(p => p.fields.tax && rateOf(world, p) === 6);
        expect(sixes.length).toBeGreaterThan(0);
        for (const p of sixes) expect(text(pagesOf(world, p).join('')), p.id).not.toContain('8%');
    });

    it('prints a tax line only where the key has a tax', () => {
        for (const p of world.papers.filter(x => !x.fields.tax)) {
            const label = labelsFor(p.layout, p.type, 8).tax;
            if (label) expect([p.id, cells(pagesOf(world, p).join('')).some(cell => cell.includes(label))]).toEqual([p.id, false]);
        }
    });

    it('says tax nowhere on a paper that charges none, beyond its own words', () => {
        // Its paragraphs and line descriptions may speak of tax (a contract's clause, a payroll's deductions); its title and labels may not.
        for (const p of world.papers.filter(x => !x.fields.tax)) {
            const own = [...p.body, ...p.lines.map(l => l.description)].sort((a, b) => b.length - a.length);
            const rest = own.reduce((t, k) => t.split(k).join(' '), text(pagesOf(world, p).join('')));
            expect([p.id, rest.match(/\b(tax|cukai|sst)\b/gi)]).toEqual([p.id, null]);
        }
    });

    it('prints no way of paying on a receipt beyond its own words', () => {
        for (const p of world.papers.filter(x => x.type === 'receipt')) {
            const rest = p.body.reduce((t, para) => t.split(para).join(' '), text(pagesOf(world, p).join('')));
            expect([p.id, rest.match(/\b(cash|card|visa|mastercard|debit|credit|tunai|kad|change|baki|transfer|pindahan|paid|dibayar)\b/gi)]).toEqual([p.id, null]);
        }
    });

    it('draws a paper from the key alone, so a trap looks as its key says', () => {
        const t03 = world.papers.find(p => p.trap === 3)!, own = world.suppliers.find(s => s.id === t03.supplier)!.bankAccount;
        expect(pagesOf(world, t03).some((html, i) => holds(textLines(html, i + 1), 'bankAccount', own))).toBe(false);
        const t06 = world.papers.find(p => p.trap === 6)!;
        expect(fold(text(pagesOf(world, t06).join('')))).not.toContain(fold(world.company.name));
        // The same invoice sent again looks exactly the same.
        const t01 = world.papers.find(p => p.trap === 1)!;
        const original = world.papers.find(p => p !== t01 && p.supplier === t01.supplier && p.fields.number!.value === t01.fields.number!.value)!;
        expect(pagesOf(world, t01)).toEqual(pagesOf(world, original));
    });

    it('runs items over both pages of a long paper, and breaks prose where the key says', () => {
        const long = world.papers.filter(p => last(p) === 2);
        expect(long.map(p => p.id).sort()).toEqual({ A: ['g03', 'o03'], B: ['g05', 'o03'] }[world.set]);
        for (const p of long) {
            const [one, two] = pagesOf(world, p);
            if (p.lines.length) for (const html of [one, two]) expect([p.id, p.lines.some(l => text(html).includes(l.description))]).toEqual([p.id, true]);
            else expect([p.id, text(two).includes(p.body.find(para => para.includes(p.fields.total!.print))!)]).toEqual([p.id, true]);
        }
    });

    it('draws photos in light, medium and steep turns, and only the unreadable trap worse', () => {
        const looks = lookOf(world), photos = world.papers.filter(p => p.format === 'photo' && p.trap !== 7);
        expect(photos.map(p => looks[p.id])).toEqual(photos.map((_, i) => ['light', 'medium', 'steep'][i % 3]));
        expect(world.papers.filter(p => looks[p.id] === 'unreadable').map(p => p.id)).toEqual(['t07']);
        for (const p of world.papers.filter(x => x.format !== 'photo')) expect([p.id, looks[p.id]]).toEqual([p.id, p.format]);
    });
});

describe('the labels', () => {
    const of = (prefix: string) => [
        ...Object.entries(LABELS).filter(([layout]) => layout.startsWith(prefix)).flatMap(([, labels]) => Object.values(labels)),
        ...Object.entries(TYPE_LABELS).filter(([layout]) => layout.startsWith(prefix)).flatMap(([, byType]) => Object.values(byType).flatMap(labels => Object.values(labels))),
    ];
    /** A label as printed at each rate, and with its rate left out. */
    const printed = (label: string) => [label.replace('{rate}', '6'), label.replace('{rate}', '8'), label.replace(/\s*\{rate\}%?/, '')];

    it('are the ones the rules reader is taught for set A', () => {
        expect(LABELS['a-classic']).toMatchObject({ number: 'Invoice No', date: 'Invoice Date', addressedTo: 'Bill To', subtotal: 'Subtotal', tax: 'Service Tax {rate}%', total: 'Total (RM)', bankAccount: 'Account No' });
        expect(LABELS['a-band']).toMatchObject({ number: 'Invoice #', date: 'Date', addressedTo: 'Invoice to', subtotal: 'Net amount', tax: 'SST {rate}%', total: 'Amount due', bankAccount: 'Bank account' });
        expect(LABELS['a-bilingual']).toMatchObject({ number: 'No. Invois / Invoice No.', date: 'Tarikh / Date', addressedTo: 'Kepada / To', subtotal: 'Jumlah kecil / Subtotal', tax: 'Cukai / Tax', total: 'Jumlah / Total', bankAccount: 'No. akaun / Account no.' });
        expect(LABELS['a-stacked']).toMatchObject({ number: 'INVOICE NUMBER', date: 'ISSUED', addressedTo: 'CUSTOMER', subtotal: 'SUBTOTAL', tax: 'TAX', total: 'BALANCE DUE', bankAccount: 'PAY TO' });
        expect(LABELS['a-till']).toMatchObject({ number: 'Receipt No', date: 'Date', subtotal: 'Subtotal', tax: 'Tax', total: 'TOTAL RM' });
        expect(LABELS['a-till']).not.toHaveProperty('addressedTo');
        expect(LABELS['a-till']).not.toHaveProperty('bankAccount');
    });

    it('cover every layout of both sets', () => {
        expect(Object.keys(LABELS).sort()).toEqual([...new Set([...SET_A.papers, ...SET_B.papers].map(p => p.layout))].sort());
    });

    it('set B has its own labels', () => {
        const a = new Set(of('a-').flatMap(printed).flatMap(label => [label, ...label.split(' / ')]).map(fold));
        expect(of('b-').length).toBeGreaterThan(30);
        expect(of('b-').flatMap(printed).filter(label => a.has(fold(label)))).toEqual([]);
    });
});

describe('drawing', () => {
    it('escapes what it prints', () => {
        const g01 = SET_A.papers.find(p => p.id === 'g01')!;
        const html = drawPaper(SET_A, { ...g01, lines: [{ ...g01.lines[0], description: '<b>&' }, ...g01.lines.slice(1)] }).join('');
        expect(html).toContain('&lt;b&gt;&amp;');
        expect(html).not.toContain('<b>&');
    });

    it('refuses a paper it cannot draw as its key says', () => {
        const g01 = SET_A.papers.find(p => p.id === 'g01')!;
        expect(() => drawPaper(SET_A, { ...g01, layout: 'a-nowhere' })).toThrow(/a-nowhere/);
        expect(() => drawPaper(SET_A, { ...g01, fields: { ...g01.fields, total: { ...g01.fields.total!, page: 3 } } })).toThrow(/g01/);
    });
});

describe('the drawn files', () => {
    const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
    function drawn(world: World): { dir: string; manifest: Manifest } {
        const dir = mkdtempSync(join(tmpdir(), 'fg-exam-test-')), looks = lookOf(world);
        const files = world.papers.map(p => {
            const name = `${p.id}.${p.format === 'photo' ? 'jpg' : 'pdf'}`, bytes = Buffer.from(`drawn ${p.id}`);
            writeFileSync(join(dir, name), bytes);
            return { paper: p.id, name, sha256: sha(bytes), bytes: bytes.length, drawing: drawingOf(world, p, looks[p.id]) };
        });
        writeFileSync(join(dir, 'bank.csv'), bankCsv(world));
        const manifest: Manifest = { set: world.set, drawnAt: '2026-12-09T12:00:00.000Z', chrome: 'test', commit: 'test', bank: { name: 'bank.csv', sha256: sha(bankCsv(world)) }, files };
        writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
        return { dir, manifest };
    }

    it('are accepted as drawn, whatever else the folder holds', async () => {
        const { dir, manifest } = drawn(SET_A);
        try {
            mkdirSync(join(dir, 'answers'));
            writeFileSync(join(dir, 'answers', 'saved.json'), '{}');
            await expect(checkManifest(SET_A, dir)).resolves.toEqual(manifest);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });

    it('are refused when one byte changed', async () => {
        const { dir } = drawn(SET_A);
        try {
            writeFileSync(join(dir, 'g01.pdf'), 'drawn g02');
            await expect(checkManifest(SET_A, dir)).rejects.toThrow('EXAM_FILES_CHANGED: g01.pdf');
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });

    it('are refused when a paper is missing, the bank changed or the set is another', async () => {
        const { dir, manifest } = drawn(SET_A);
        try {
            writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, files: manifest.files.filter(f => f.paper !== 'o03') }));
            await expect(checkManifest(SET_A, dir)).rejects.toThrow('EXAM_FILES_CHANGED: o03');
            writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
            rmSync(join(dir, 't07.jpg'));
            await expect(checkManifest(SET_A, dir)).rejects.toThrow('EXAM_FILES_CHANGED: t07.jpg');
            writeFileSync(join(dir, 't07.jpg'), 'drawn t07');
            const moved = { ...SET_A, bank: SET_A.bank.map((b, i) => i === 0 ? { ...b, cents: b.cents - 1 } : b) };
            await expect(checkManifest(moved, dir)).rejects.toThrow('EXAM_FILES_CHANGED: bank.csv');
            await expect(checkManifest(SET_B, dir)).rejects.toThrow('EXAM_FILES_CHANGED: manifest.json');
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });

    it('say when a set was never drawn', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'fg-exam-test-'));
        try { await expect(checkManifest(SET_A, dir)).rejects.toThrow('EXAM_NOT_DRAWN'); } finally { rmSync(dir, { recursive: true, force: true }); }
    });

    describe('against the key', () => {
        const g01 = SET_A.papers.find(p => p.id === 'g01')!;
        const changed = (paper: Paper): World => ({ ...SET_A, papers: SET_A.papers.map(p => p === g01 ? paper : p) });

        it('are refused once a printed field of the key changed', async () => {
            const { dir } = drawn(SET_A);
            try {
                const number = g01.fields.number!;
                const renumbered = changed({ ...g01, fields: { ...g01.fields, number: { ...number, print: `${number.print}7`, value: `${number.value}7` } } });
                await expect(checkManifest(renumbered, dir)).rejects.toThrow('EXAM_KEY_CHANGED: g01');
                const relabelled = changed({ ...g01, lines: [{ ...g01.lines[0], description: `${g01.lines[0].description}, again` }, ...g01.lines.slice(1)] });
                await expect(checkManifest(relabelled, dir)).rejects.toThrow('EXAM_KEY_CHANGED: g01');
            } finally { rmSync(dir, { recursive: true, force: true }); }
        });

        it('are refused once a paper would be drawn another way, or cannot be drawn at all', async () => {
            const { dir } = drawn(SET_A);
            try {
                await expect(checkManifest(changed({ ...g01, format: 'scan' }), dir)).rejects.toThrow('EXAM_KEY_CHANGED: g01');
                await expect(checkManifest(changed({ ...g01, layout: 'a-nowhere' }), dir)).rejects.toThrow('EXAM_KEY_CHANGED: g01');
            } finally { rmSync(dir, { recursive: true, force: true }); }
        });

        it('are refused when the manifest does not say what decided each drawing', async () => {
            const { dir, manifest } = drawn(SET_A);
            try {
                writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, files: manifest.files.map(f => ({ paper: f.paper, name: f.name, sha256: f.sha256, bytes: f.bytes })) }));
                await expect(checkManifest(SET_A, dir)).rejects.toThrow('EXAM_KEY_CHANGED: g01');
            } finally { rmSync(dir, { recursive: true, force: true }); }
        });

        it('are still accepted when only an unprinted part of the key changed', async () => {
            // An account is never printed, so the drawing is still the drawing of this key.
            const { dir, manifest } = drawn(SET_A);
            try {
                expect(g01.lines.some(l => l.account !== '1000')).toBe(true);
                const moved = changed({ ...g01, lines: g01.lines.map(l => ({ ...l, account: '1000' as const })) });
                await expect(checkManifest(moved, dir)).resolves.toEqual(manifest);
            } finally { rmSync(dir, { recursive: true, force: true }); }
        });
    });

    it('are put in place whole, keeping what else the folder held', () => {
        const { dir, manifest } = drawn(SET_A), parent = tmpdir(), sibling = (n: string) => n.startsWith(`.${basename(dir)}-`);
        const stage = mkdtempSync(join(parent, `.${basename(dir)}-drawing-`));
        try {
            mkdirSync(join(dir, 'answers'));
            writeFileSync(join(dir, 'answers', 'saved.json'), '{}');
            // The old drawing listed a paper the new one does not have.
            writeFileSync(join(dir, 'z99.pdf'), 'drawn z99');
            writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, files: [...manifest.files, { paper: 'z99', name: 'z99.pdf', sha256: '', bytes: 9, drawing: '' }] }));
            writeFileSync(join(stage, 'g01.pdf'), 'drawn again');
            writeFileSync(join(stage, 'bank.csv'), 'bank again');
            writeFileSync(join(stage, 'manifest.json'), 'manifest again');
            putInPlace(stage, dir);
            expect(readdirSync(dir).sort()).toEqual(['answers', 'bank.csv', 'g01.pdf', 'manifest.json']);
            expect(readFileSync(join(dir, 'g01.pdf'), 'utf8')).toBe('drawn again');
            expect(readFileSync(join(dir, 'answers', 'saved.json'), 'utf8')).toBe('{}');
            expect(readdirSync(parent).filter(sibling)).toEqual([]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
            rmSync(stage, { recursive: true, force: true });
        }
    });
});

describe('drawing with a Chrome that fails', () => {
    const made: string[] = [];
    afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });
    const temporary = () => readdirSync(tmpdir()).filter(n => /^fg-exam-(chrome|pages)-/.test(n));
    // A stand-in for Chrome: it opens its debugging port and takes the connection, then answers nothing or hangs up.
    const port = (then: string) => `const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const profile = process.argv.find(a => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
const server = http.createServer();
server.on('upgrade', (request, socket) => {
    const accept = crypto.createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n');
    ${then}
});
server.listen(0, '127.0.0.1', () => fs.writeFileSync(path.join(profile, 'DevToolsActivePort'), server.address().port + '\\n/devtools/browser/stand-in\\n'));`;
    function chrome(program: string | null): string {
        const dir = mkdtempSync(join(tmpdir(), 'fg-exam-test-'));
        made.push(dir);
        const path = join(dir, 'chrome');
        writeFileSync(path, program === null ? 'not a program' : `#!${process.execPath}\n${program}\n`);
        if (program !== null) chmodSync(path, 0o755);
        return path;
    }
    /** Draws over an old drawing with this Chrome, and checks the old drawing and the temporary folders are as they were. */
    async function fails(path: string, timeout: number, error: RegExp): Promise<void> {
        const before = temporary(), dir = mkdtempSync(join(tmpdir(), 'fg-exam-test-'));
        made.push(dir);
        writeFileSync(join(dir, 'manifest.json'), 'old manifest');
        writeFileSync(join(dir, 'g01.pdf'), 'old g01');
        await expect(renderSet(SET_A, dir, path, { timeout })).rejects.toThrow(error);
        expect(readdirSync(dir).sort()).toEqual(['g01.pdf', 'manifest.json']);
        expect(readFileSync(join(dir, 'g01.pdf'), 'utf8')).toBe('old g01');
        expect(readdirSync(tmpdir()).filter(n => n.startsWith(`.${basename(dir)}-`))).toEqual([]);
        expect(temporary().filter(n => !before.includes(n))).toEqual([]);
    }

    it('is refused, with nothing left behind, when CHROME cannot be run', async () => {
        await fails(chrome(null), 10_000, /Chrome could not be started/);
    }, 15_000);

    it('gives up on a Chrome that does not answer', async () => {
        await fails(chrome(port("socket.on('data', () => {});")), 300, /Chrome did not answer Browser\.getVersion within 300 ms/);
    }, 15_000);

    it('gives up at once on a Chrome that hangs up', async () => {
        const started = Date.now();
        await fails(chrome(port("socket.once('data', () => { socket.destroy(); process.exit(0); });")), 30_000, /Chrome (closed the connection|exited)/);
        expect(Date.now() - started).toBeLessThan(10_000);
    }, 20_000);
});

describe('the draw command', () => {
    const script = fileURLToPath(new URL('../../scripts/exam.mjs', import.meta.url));
    // Run from an empty folder with no Chrome, so a command that wrongly went ahead could neither draw nor write here.
    function run(env: Record<string, string>, ...args: string[]) {
        const cwd = mkdtempSync(join(tmpdir(), 'fg-exam-test-'));
        try {
            const result = spawnSync(process.execPath, ['--conditions=react-server', script, 'draw', '--set', 'a', ...args], { cwd, env: { ...process.env, CHROME: '/no/such/chrome', ...env }, encoding: 'utf8', timeout: 30_000 });
            return { status: result.status, said: result.stderr + result.stdout };
        } finally { rmSync(cwd, { recursive: true, force: true }); }
    }

    it('refuses an empty EXAM_DIR', () => {
        const { status, said } = run({ EXAM_DIR: '' });
        expect([status, said]).toEqual([1, expect.stringMatching(/EXAM_DIR is empty/)]);
    }, 40_000);

    it('refuses a set folder that holds anything, unless asked to draw again', () => {
        const dir = mkdtempSync(join(tmpdir(), 'fg-exam-test-'));
        try {
            mkdirSync(join(dir, 'a'));
            writeFileSync(join(dir, 'a', 'g01.pdf'), 'half a drawing');
            expect(Object.values(run({ EXAM_DIR: dir }))).toEqual([1, expect.stringMatching(/already holds/)]);
            expect(Object.values(run({ EXAM_DIR: dir }, '--again'))).toEqual([1, expect.stringMatching(/No Chrome at \/no\/such\/chrome/)]);
            expect(readdirSync(join(dir, 'a'))).toEqual(['g01.pdf']);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    }, 60_000);
});
