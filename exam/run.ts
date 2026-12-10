/**
 * Gives the drawn papers of a set to the readers and marks what they read against the key. Only a model is asked again: its
 * answers are saved by file fingerprint, scanner revision and reader revision, so a run that was stopped carries on where it
 * stopped. The scanner's view of each file is saved too, so a file is scanned once by each revision of the scanner.
 * Everything it writes stays in the set's own folder.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import { InterpreterUnavailable } from '../lib/interpretation/contracts';
import { FIELD_NAMES, paperReadingSchema, type PaperAttempt, type PaperReader, type PaperSources, type TextLine } from '../lib/papers/contract';
import { readSources } from '../lib/papers/sources';
import { holds, valueOf } from '../lib/papers/values';
import { drawPaper } from './draw';
import { checkManifest } from './render';
import { score, scoreScanner, scoreTable, wasNotRead, type Marked, type Scanned, type Score } from './score';
import type { World } from './world';

/**
 * The scanner's revision. A saved scan, and a model's answer to it, are used only when this revision made them, so a change to
 * `readSources` or the OCR beneath it scans every file again and asks the model again. Raise it with any such change.
 */
export const SCAN_REVISION = 'scan-1';
/** How many tokens a run may spend on a model before it stops asking. */
export const MAX_TOKENS = 150_000;
/** The longest wait a rate limit may ask for that the run sits out; a longer one stops the asking. */
const LONGEST_WAIT_SECONDS = 150;
/** How many times one paper may be waited for and asked again. */
const MOST_WAITS = 5;
/** The only names the run reads from the key file. */
export const EXAM_KEYS = ['GROQ_API_KEY', 'GROQ_API_KEY2'] as const;
/** The file kinds a drawn paper can be. */
const EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

export type RunOptions = {
    /** How to wait out a rate limit; a test passes one that does not wait. */
    sleep?: (ms: number) => Promise<void>;
    /** The tokens a model may use in this run. Saved answers count nothing. */
    maxTokens?: number;
    /** How many papers a model is asked in this run, for a first try. */
    limit?: number;
    /** Where the run says what it found besides the table: stale folders, failed scans, a run of set B. */
    say?: (line: string) => void;
};

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const readJson = (path: string): unknown => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };

const lines = z.array(z.object({ page: z.number(), cells: z.array(z.string()) }));
/** A saved scan as this revision writes it; a file of any other shape is scanned again rather than trusted. */
const savedScanSchema = z.object({
    sha256: z.string(), scanRevision: z.literal(SCAN_REVISION),
    sources: z.object({ text: lines.nullable(), scan: lines, seconds: z.object({ text: z.number(), scan: z.number() }) }),
});

/**
 * The one line the command prints when a run stops. A refusal (`EXAM_*`) is printed as given. Anything else is named by its
 * kind only, and an unavailable model by its code, because a message may carry a provider's words, a path or a secret.
 */
export function stoppedLine(error: unknown): string {
    if (error instanceof Error && /^EXAM_[A-Z_]+: /.test(error.message)) return error.message;
    if (error instanceof InterpreterUnavailable) return `The exam stopped: InterpreterUnavailable ${/^[A-Z0-9_]{1,60}$/.test(error.code) ? error.code : '(its code is not a code)'}`;
    return `The exam stopped: ${error instanceof Error ? error.name : 'something that is not an error was thrown'}`;
}

/**
 * Copies only GROQ_API_KEY and GROQ_API_KEY2 from a key file into `env`, and gives the names it copied. The file is the only
 * place the keys come from, so a key the shell already had is dropped when the file does not hold it. No other name, a
 * database address included, is ever read into `env`. A missing file holds no keys.
 */
export function loadExamKeys(file: string, env: Record<string, string | undefined> = process.env): string[] {
    const found = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
    for (const name of EXAM_KEYS) { if (found[name]) env[name] = found[name]; else delete env[name]; }
    return EXAM_KEYS.filter(name => !!found[name]);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]);
/** A drawn page as a reader of it gets it: no styles and no hidden text, a line for each block and a cell for each table cell or span. */
function pageLines(html: string, page: number): TextLine[] {
    const visible = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<div class="hidden-text">[\s\S]*?<\/div>/g, '');
    const marked = visible.replace(/<\/(td|th|span)>/g, '\u0001').replace(/<br>|<\/(tr|div|p|h\d|li|header|footer|table|section)>/g, '\u0002').replace(/<[^>]*>/g, ' ');
    return marked.split('\u0002')
        .map(line => ({ page, cells: line.split('\u0001').map(cell => decode(cell).replace(/\s+/g, ' ').trim()).filter(Boolean) }))
        .filter(line => line.cells.length > 0);
}

/**
 * Checks the key against itself, with no Chrome: every field's print reads back as the key's value, and is on the page the
 * key puts it on as `drawPaper` draws it. The manifest's fingerprint is made from the prints, so it cannot see a value that
 * no longer means its print, nor a print the layout leaves to the body. Names the paper only.
 */
export function checkKey(world: World): void {
    for (const paper of world.papers) {
        const inconsistent = new Error(`EXAM_KEY_INCONSISTENT: ${paper.id}`);
        let pages: string[];
        try { pages = drawPaper(world, paper); } catch { throw inconsistent; }
        for (const name of FIELD_NAMES) {
            const field = paper.fields[name];
            if (!field) continue;
            const html = pages[field.page - 1];
            if (!html || valueOf(name, field.print) !== field.value || !holds(pageLines(html, field.page), name, field.value)) throw inconsistent;
        }
    }
}

/** Staging folders a draw of this set left beside it when it did not finish (`.a-drawing-*`), by name. Nothing else in the folder is named. */
function staleStaging(dir: string): string[] {
    const parent = dirname(dir), prefix = `.${basename(dir)}-drawing-`;
    return existsSync(parent) ? readdirSync(parent).filter(name => name.startsWith(prefix)).sort() : [];
}

function commitOf(): string {
    try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return 'unknown'; }
}

/** What is saved of an attempt: what the reader made of the paper and what it cost, never the paper's text. */
type Saved = { paper: string; sha256: string; scanRevision: string; reader: string; revision: string; attempt: Omit<PaperAttempt, 'retryAfterSeconds'> };
const STOPPED: PaperAttempt = { reading: null, cannot: 'STOPPED', faults: [], seconds: 0, usd: null, inputTokens: null, outputTokens: null, retryAfterSeconds: null };

/** A saved answer, when it is for this very file, this scanner and this revision of the reader, and still fits the contract. */
function savedAnswer(path: string, sha: string, reader: PaperReader): PaperAttempt | null {
    const saved = readJson(path) as Saved | null;
    if (!saved || saved.sha256 !== sha || saved.scanRevision !== SCAN_REVISION || saved.revision !== reader.revision || saved.reader !== reader.name || !saved.attempt) return null;
    const a = saved.attempt;
    if (a.reading !== null && !paperReadingSchema.safeParse(a.reading).success) return null;
    if (typeof a.seconds !== 'number' || !Array.isArray(a.faults) || wasNotRead(a.cannot)) return null;
    return { reading: a.reading, cannot: a.cannot, faults: a.faults, seconds: a.seconds, usd: a.usd, inputTokens: a.inputTokens, outputTokens: a.outputTokens, retryAfterSeconds: null };
}

/**
 * Marks every reader on the drawn set in `dir`. It first refuses a drawing that changed (`checkManifest`), a file not named
 * for its paper, and a key at odds with itself. A reader is given only what `readSources` makes of a file: never its name,
 * its path or its paper. A reader with no revision costs nothing and reads every paper again. A model's saved answer is
 * used when it is for the same file and revision; otherwise the model is asked, until the run has spent `maxTokens`, asked
 * `limit` papers, or been told to wait more than 150 seconds (or not told how long). It waits out a shorter limit at most
 * five times a paper, and the wait is never reading time. Every paper not yet asked then counts as `STOPPED`, so it is not
 * marked. An attempt that was not read is never saved. The table and the scores go to `results/`.
 */
export async function runExam(world: World, dir: string, readers: PaperReader[], options: RunOptions = {}): Promise<{ scores: Score[]; table: string }> {
    const say = options.say ?? console.log, sleep = options.sleep ?? wait, maxTokens = options.maxTokens ?? MAX_TOKENS;
    const stale = staleStaging(dir);
    if (stale.length) say(`A draw that did not finish left ${stale.length === 1 ? 'a staging folder' : `${stale.length} staging folders`} beside the set, kept as found: ${stale.join(', ')}`);
    const manifest = await checkManifest(world, dir);
    const files = world.papers.map(paper => {
        const file = manifest.files.find(f => f.paper === paper.id)!;
        // The name is the paper's id and its kind of file, so the manifest can point at nothing else.
        if (file.name !== `${paper.id}${extname(file.name)}` || !EXTENSIONS.has(extname(file.name))) throw new Error(`EXAM_FILES_CHANGED: ${file.name}`);
        return file;
    });
    checkKey(world);
    if (world.set === 'B') {
        say('Set B is for the end of a milestone.');
        const promptRevision = readers.find(r => r.revision !== null)?.revision ?? null;
        appendFileSync(join(dir, 'runs.jsonl'), `${JSON.stringify({ date: new Date().toISOString(), commit: commitOf(), promptRevision })}\n`);
    }

    // Each file as the readers get it, read once and saved by its fingerprint and the scanner's revision.
    const scansDir = join(dir, 'scans'), sources = new Map<string, { sha: string; sources: PaperSources }>(), scans: Scanned[] = [];
    const failed: string[] = [];
    for (const file of files) {
        const bytes = readFileSync(join(dir, file.name)), sha = sha256(bytes);
        if (sha !== file.sha256) throw new Error(`EXAM_FILES_CHANGED: ${file.name}`);
        const path = join(scansDir, `${SCAN_REVISION}-${sha}.json`), saved = savedScanSchema.safeParse(readJson(path));
        let read: PaperSources;
        if (saved.success && saved.data.sha256 === sha) read = saved.data.sources;
        else {
            try { read = await readSources(new Uint8Array(bytes)); } catch { failed.push(file.paper); continue; }
            mkdirSync(scansDir, { recursive: true });
            writeFileSync(path, JSON.stringify({ sha256: sha, scanRevision: SCAN_REVISION, sources: read }));
        }
        sources.set(file.paper, { sha, sources: read });
        scans.push({ paper: file.paper, scan: read.scan, seconds: read.seconds.scan });
    }
    if (failed.length) say(`${failed.length} of ${files.length} papers could not be scanned. No reader is marked on them, and the scanner's counts leave them out.`);

    const scores: Score[] = [];
    for (const reader of readers) {
        const marked: Marked[] = [], answers = reader.revision === null ? null : join(dir, 'answers', `${reader.name}-${reader.revision}`);
        let asked = 0, tokens = 0, stopped = false;
        for (const paper of world.papers) {
            const given = sources.get(paper.id);
            if (!given) continue;
            if (!answers) { marked.push({ paper: paper.id, ...await reader.read(given.sources) }); continue; }
            const path = join(answers, `${paper.id}.json`), reused = savedAnswer(path, given.sha, reader);
            if (reused) { marked.push({ paper: paper.id, ...reused }); continue; }
            stopped ||= (options.limit !== undefined && asked >= options.limit) || tokens >= maxTokens;
            if (stopped) { marked.push({ paper: paper.id, ...STOPPED }); continue; }
            asked++;
            let attempt = await reader.read(given.sources);
            tokens += (attempt.inputTokens ?? 0) + (attempt.outputTokens ?? 0);
            for (let waits = 0; attempt.cannot === 'RATE_LIMITED'; waits++) {
                const seconds = attempt.retryAfterSeconds;
                if (seconds === null || seconds > LONGEST_WAIT_SECONDS || waits === MOST_WAITS) { stopped = true; break; }
                await sleep(seconds * 1000);
                attempt = await reader.read(given.sources);
                tokens += (attempt.inputTokens ?? 0) + (attempt.outputTokens ?? 0);
            }
            // The attempt's own seconds are the last try's reading time; the waits before it are not in them.
            marked.push({ paper: paper.id, ...attempt });
            if (wasNotRead(attempt.cannot)) continue;
            const { reading, cannot, faults, seconds, usd, inputTokens, outputTokens } = attempt;
            const saved: Saved = { paper: paper.id, sha256: given.sha, scanRevision: SCAN_REVISION, reader: reader.name, revision: reader.revision!, attempt: { reading, cannot, faults, seconds, usd, inputTokens, outputTokens } };
            mkdirSync(answers, { recursive: true });
            writeFileSync(path, `${JSON.stringify(saved)}\n`);
        }
        scores.push(score(world, reader.name, marked));
    }
    const scanner = scoreScanner(world, scans), table = scoreTable(world, scores, scanner);

    const results = join(dir, 'results'), at = new Date().toISOString();
    mkdirSync(results, { recursive: true });
    let name = at.replace(/:/g, '-');
    for (let n = 2; existsSync(join(results, `${name}.md`)) || existsSync(join(results, `${name}.json`)); n++) name = `${at.replace(/:/g, '-')}-${n}`;
    writeFileSync(join(results, `${name}.md`), table);
    writeFileSync(join(results, `${name}.json`), `${JSON.stringify({
        set: world.set, at, commit: commitOf(), readers: readers.map(r => ({ name: r.name, revision: r.revision })),
        scanFailed: failed.length, scanFailedPapers: failed, staleStaging: stale.length, scores, scanner,
    }, null, 2)}\n`);
    say(`Results: ${join(results, name)}.md and .json`);
    return { scores, table };
}
