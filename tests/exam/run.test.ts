import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawPaper } from '../../exam/draw';
import { checkKey, loadExamKeys, runExam, SCAN_REVISION, stoppedLine } from '../../exam/run';
import { drawingOf, lookOf, type Manifest } from '../../exam/render';
import { SET_A } from '../../exam/set-a';
import { SET_B } from '../../exam/set-b';
import { bankCsv, type Paper, type World } from '../../exam/world';
import { InterpreterUnavailable } from '../../lib/interpretation/contracts';
import { KIND_OF, type PaperAttempt, type PaperReader, type PaperReading, type PaperSources } from '../../lib/papers/contract';
import { readSources } from '../../lib/papers/sources';
import { valueOf } from '../../lib/papers/values';

// The scanner is not what is tested here. A drawn file in these tests is the words "drawn <paper>", and its sources are those
// words, so a fake reader can tell which paper it was given from what it was given alone. A file that starts "broken" cannot be scanned.
vi.mock('../../lib/papers/sources', () => ({
    readSources: vi.fn(async (bytes: Uint8Array): Promise<PaperSources> => {
        const text = Buffer.from(bytes).toString('utf8');
        if (text.startsWith('broken')) throw new Error('SCAN_FAILED: page 1 could not be drawn for the scanner');
        return { text: [{ page: 1, cells: [text] }], scan: [{ page: 1, cells: [text] }], seconds: { text: 0.5, scan: 1.5 } };
    }),
}));

// A small world of three set A papers, one of each format.
const pick = (format: Paper['format']) => SET_A.papers.find(p => p.format === format && p.trap === null)!;
const WORLD: World = { ...SET_A, papers: [pick('pdf'), pick('scan'), pick('photo')] };
const IDS = WORLD.papers.map(p => p.id);
const [FIRST, SECOND, THIRD] = IDS;

const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const folders: string[] = [];
afterEach(() => { for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.mocked(readSources).mockClear(); });

/** Draws a world into `<new folder>/<set>` as the draw command would, without Chrome: each file holds `drawn <paper>`, or what `bytes` says. */
function drawn(world: World, bytes: (p: Paper) => string | Buffer = p => `drawn ${p.id}`, name: (p: Paper) => string = p => `${p.id}.${p.format === 'photo' ? 'jpg' : 'pdf'}`) {
    const root = mkdtempSync(join(tmpdir(), 'fg-exam-run-')), dir = join(root, world.set.toLowerCase()), looks = lookOf(world);
    folders.push(root);
    mkdirSync(dir);
    const files = world.papers.map(p => {
        writeFileSync(join(dir, name(p)), bytes(p));
        return { paper: p.id, name: name(p), sha256: sha(bytes(p)), bytes: Buffer.byteLength(bytes(p)), drawing: drawingOf(world, p, looks[p.id]) };
    });
    writeFileSync(join(dir, 'bank.csv'), bankCsv(world));
    const manifest: Manifest = { set: world.set, drawnAt: '2026-12-10T12:00:00.000Z', chrome: 'test', commit: 'test', bank: { name: 'bank.csv', sha256: sha(bankCsv(world)) }, files };
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
    return { root, dir };
}

/** What a reader that reads every printed word as the key means it would answer. */
function fromKey(id: string): PaperReading {
    const p = WORLD.papers.find(paper => paper.id === id)!;
    return {
        kind: KIND_OF[p.type as keyof typeof KIND_OF], type: p.type,
        fields: Object.entries(p.fields).map(([name, f]) => ({ name: name as keyof Paper['fields'], value: f!.value, page: f!.page, quote: f!.print })),
        lines: p.lines.map(l => ({ ...l })), refers: [...p.refers],
    };
}
const idOf = (sources: PaperSources) => sources.text![0].cells[0].replace(/^drawn /, '');
const answered = (id: string): PaperAttempt => ({ reading: fromKey(id), cannot: null, faults: [], seconds: 2, usd: 0.001, inputTokens: 400, outputTokens: 200, retryAfterSeconds: null });
const limited = (wait: number | null): Partial<PaperAttempt> => ({ reading: null, cannot: 'RATE_LIMITED', seconds: 0.3, usd: null, inputTokens: null, outputTokens: null, retryAfterSeconds: wait });

/** A model reader whose answer to each try at a paper is the key's reading, changed by `plan`. It records what it was asked. */
function model(plan: (id: string, tries: number) => Partial<PaperAttempt> = () => ({}), revision = 'paper-test') {
    const asked: string[] = [], tries = new Map<string, number>();
    const reader: PaperReader = {
        name: 'groq', revision,
        async read(sources) {
            const id = idOf(sources), n = (tries.get(id) ?? 0) + 1;
            asked.push(id);
            tries.set(id, n);
            return { ...answered(id), ...plan(id, n) };
        },
    };
    return { reader, asked };
}
/** A reader that costs nothing, as the rules reader does. */
function rules() {
    const asked: string[] = [];
    const reader: PaperReader = { name: 'rules', revision: null, async read(sources) { asked.push(idOf(sources)); return { ...answered(idOf(sources)), usd: 0, inputTokens: null, outputTokens: null }; } };
    return { reader, asked };
}
const quiet = () => {
    const said: string[] = [];
    return { said, say: (line: string) => { said.push(line); } };
};
const noSleep = () => {
    const waits: number[] = [];
    return { waits, sleep: async (ms: number) => { waits.push(ms); } };
};
const answerFile = (dir: string, id: string, revision = 'paper-test') => join(dir, 'answers', `groq-${revision}`, `${id}.json`);
const groqScore = (scores: { reader: string; notMarked: string[] }[]) => scores.find(s => s.reader === 'groq')!;

describe('the exam refuses to mark', () => {
    it('refuses to mark papers that changed', async () => {
        const { dir } = drawn(WORLD), { reader, asked } = model();
        writeFileSync(join(dir, `${FIRST}.pdf`), `drawn ${FIRST}!`);
        await expect(runExam(WORLD, dir, [reader], { ...quiet(), ...noSleep() })).rejects.toThrow(`EXAM_FILES_CHANGED: ${FIRST}.pdf`);
        expect(asked).toEqual([]);
    });

    it('refuses a file that is not named for its paper, and reads nothing', async () => {
        const swapped = (p: Paper) => p.id === FIRST ? `${SECOND}.pdf` : p.id === SECOND ? `${FIRST}.pdf` : `${p.id}.jpg`;
        const { dir } = drawn(WORLD, p => `drawn ${p.id}`, swapped), { reader, asked } = model();
        // The first paper's file is listed under the second paper's name, and the error names that file.
        await expect(runExam(WORLD, dir, [reader], { ...quiet(), ...noSleep() })).rejects.toThrow(new RegExp(`^EXAM_FILES_CHANGED: ${SECOND}\\.pdf$`));
        expect([asked, vi.mocked(readSources).mock.calls.length]).toEqual([[], 0]);
    });

    it('refuses a key whose value no longer means what it prints, naming the paper only', async () => {
        const { dir } = drawn(WORLD), { reader, asked } = model();
        const paper = WORLD.papers[0], date = paper.fields.date!;
        // The drawing is made from the prints, so the manifest cannot see a value that changed under the same print.
        const changed: World = { ...WORLD, papers: WORLD.papers.map(p => p === paper ? { ...p, fields: { ...p.fields, date: { ...date, value: '2001-01-01' } } } : p) };
        await expect(runExam(changed, dir, [reader], { ...quiet(), ...noSleep() })).rejects.toThrow(new RegExp(`^EXAM_KEY_INCONSISTENT: ${paper.id}$`));
        expect(asked).toEqual([]);
    });

    it('refuses a key whose print means its value but is not on the page the key puts it on', () => {
        // The till layout never draws a due date, so a due date added to a till receipt is in the key and on no page.
        const till = SET_A.papers.find(p => p.layout === 'a-till' && !p.fields.dueDate)!, dueDate = { print: '29 February 2028', value: '2028-02-29', page: 1 };
        const paper: Paper = { ...till, fields: { ...till.fields, dueDate } }, world: World = { ...SET_A, papers: [paper] };
        expect(valueOf('dueDate', dueDate.print)).toBe(dueDate.value);
        expect(drawPaper(world, paper).join('')).not.toContain(dueDate.print);
        expect(() => checkKey(world)).toThrow(new RegExp(`^EXAM_KEY_INCONSISTENT: ${till.id}$`));
    });

    it('finds the key of both sets consistent with what it prints', () => {
        expect(() => checkKey(SET_A)).not.toThrow();
        expect(() => checkKey(SET_B)).not.toThrow();
    });
});

describe('asking the model', () => {
    it('asks only for what is missing', async () => {
        const { dir } = drawn(WORLD);
        const first = model(id => id === THIRD ? limited(600) : {}), waiting = noSleep();
        const one = await runExam(WORLD, dir, [first.reader], { ...quiet(), ...waiting });
        expect(first.asked).toEqual(IDS);
        expect(waiting.waits).toEqual([]);
        expect(groqScore(one.scores).notMarked).toEqual([THIRD]);
        expect(one.table).toMatch(/^INCOMPLETE/);
        expect([FIRST, SECOND, THIRD].map(id => existsSync(answerFile(dir, id)))).toEqual([true, true, false]);

        const second = model();
        const two = await runExam(WORLD, dir, [second.reader], { ...quiet(), ...noSleep() });
        expect(second.asked).toEqual([THIRD]);
        expect(two.table).not.toContain('INCOMPLETE');
        // A saved answer keeps its seconds and cost, so a resumed run costs what the whole set cost.
        expect(groqScore(two.scores)).toMatchObject({ notMarked: [], marked: 3, usd: 0.003 });
    });

    it('reuses a saved answer only when its file and the reader revision both match', async () => {
        const { dir } = drawn(WORLD);
        await runExam(WORLD, dir, [model().reader], { ...quiet(), ...noSleep() });
        const same = model();
        await runExam(WORLD, dir, [same.reader], { ...quiet(), ...noSleep() });
        expect(same.asked).toEqual([]);
        const saved = (id: string) => JSON.parse(readFileSync(answerFile(dir, id), 'utf8'));
        writeFileSync(answerFile(dir, SECOND), JSON.stringify({ ...saved(SECOND), sha256: '0'.repeat(64) }));
        writeFileSync(answerFile(dir, THIRD), JSON.stringify({ ...saved(THIRD), revision: 'paper-0' }));
        const again = model();
        await runExam(WORLD, dir, [again.reader], { ...quiet(), ...noSleep() });
        expect(again.asked).toEqual([SECOND, THIRD]);
        const revised = model(undefined, 'paper-next');
        await runExam(WORLD, dir, [revised.reader], { ...quiet(), ...noSleep() });
        expect(revised.asked).toEqual(IDS);
    });

    it('saves what the reader or the paper caused, never an attempt that was not read, and never page text', async () => {
        const { dir } = drawn(WORLD);
        const plan = (id: string) => id === FIRST ? { reading: null, cannot: 'TIMED_OUT' } : id === SECOND ? { reading: null, cannot: 'PROVIDER_HTTP_503' } : {};
        await runExam(WORLD, dir, [model(plan).reader], { ...quiet(), ...noSleep() });
        expect(IDS.map(id => existsSync(answerFile(dir, id)))).toEqual([true, false, true]);
        const saved = JSON.parse(readFileSync(answerFile(dir, THIRD), 'utf8'));
        expect(Object.keys(saved.attempt).sort()).toEqual(['cannot', 'faults', 'inputTokens', 'outputTokens', 'reading', 'seconds', 'usd']);
        expect(JSON.stringify(saved)).not.toContain(`drawn ${THIRD}`);
        const again = model();
        await runExam(WORLD, dir, [again.reader], { ...quiet(), ...noSleep() });
        expect(again.asked).toEqual([SECOND]);
    });

    it('waits when told to', async () => {
        const { dir } = drawn(WORLD), waiting = noSleep();
        const { reader, asked } = model((id, tries) => id === SECOND && tries === 1 ? limited(20) : id === SECOND ? { seconds: 7 } : {});
        const { scores, table } = await runExam(WORLD, dir, [reader], { ...quiet(), ...waiting });
        expect(asked).toEqual([FIRST, SECOND, SECOND, THIRD]);
        expect(waiting.waits.length).toBe(1);
        expect(waiting.waits[0]).toBeGreaterThanOrEqual(20_000);
        // The paper took 7 seconds to read; the 20 seconds of waiting are not reading.
        expect(JSON.parse(readFileSync(answerFile(dir, SECOND), 'utf8')).attempt.seconds).toBe(7);
        expect(groqScore(scores)).toMatchObject({ notMarked: [], seconds: { median: 2, longest: 7 } });
        expect(table).not.toContain('INCOMPLETE');
    });

    it('waits out a stated wait of exactly 150 seconds', async () => {
        const { dir } = drawn(WORLD), waiting = noSleep();
        const { reader, asked } = model((id, tries) => id === FIRST && tries === 1 ? limited(150) : {});
        const { scores } = await runExam(WORLD, dir, [reader], { ...quiet(), ...waiting });
        expect([asked, waiting.waits]).toEqual([[FIRST, FIRST, SECOND, THIRD], [150_000]]);
        expect(groqScore(scores).notMarked).toEqual([]);
    });

    it('waits at most five times a paper, then stops asking', async () => {
        const { dir } = drawn(WORLD), waiting = noSleep();
        const { reader, asked } = model(id => id === FIRST ? limited(20) : {});
        const { scores } = await runExam(WORLD, dir, [reader], { ...quiet(), ...waiting });
        expect(waiting.waits).toEqual([20_000, 20_000, 20_000, 20_000, 20_000]);
        expect(asked).toEqual([FIRST, FIRST, FIRST, FIRST, FIRST, FIRST]);
        expect(groqScore(scores).notMarked).toEqual(IDS);
    });

    it('stops asking when the wait is longer than 150 seconds or not stated', async () => {
        for (const wait of [151, null]) {
            const { dir } = drawn(WORLD), waiting = noSleep();
            const { reader, asked } = model(id => id === FIRST ? limited(wait) : {});
            const { scores, table } = await runExam(WORLD, dir, [reader], { ...quiet(), ...waiting });
            expect([asked, waiting.waits]).toEqual([[FIRST], []]);
            expect(groqScore(scores).notMarked).toEqual(IDS);
            expect(table).toMatch(/^INCOMPLETE/);
            expect(IDS.map(id => existsSync(answerFile(dir, id)))).toEqual([false, false, false]);
        }
    });

    it('stops at the token limit', async () => {
        const { dir } = drawn(WORLD), { reader, asked } = model();
        const { scores, table } = await runExam(WORLD, dir, [reader], { ...quiet(), ...noSleep(), maxTokens: 1000 });
        // Each answer uses 600 tokens: the second brings the run to 1,200, so the third is never asked.
        expect(asked).toEqual([FIRST, SECOND]);
        expect(groqScore(scores).notMarked).toEqual([THIRD]);
        expect(table).toMatch(/^INCOMPLETE/);
        expect(existsSync(answerFile(dir, THIRD))).toBe(false);
    });

    it('stops when the tokens land exactly on the limit, and not one token before', async () => {
        for (const [maxTokens, expected] of [[1200, [FIRST, SECOND]], [1201, IDS]] as const) {
            const { dir } = drawn(WORLD), { reader, asked } = model();
            const { scores } = await runExam(WORLD, dir, [reader], { ...quiet(), ...noSleep(), maxTokens });
            expect(asked).toEqual(expected);
            expect(groqScore(scores).notMarked).toEqual(IDS.filter(id => !expected.includes(id)));
        }
    });

    it('stops after --limit papers, counting only the papers it asks', async () => {
        const { dir } = drawn(WORLD), first = model();
        const { scores } = await runExam(WORLD, dir, [first.reader], { ...quiet(), ...noSleep(), limit: 1 });
        expect(first.asked).toEqual([FIRST]);
        expect(groqScore(scores).notMarked).toEqual([SECOND, THIRD]);
        const second = model();
        const again = await runExam(WORLD, dir, [second.reader], { ...quiet(), ...noSleep(), limit: 1 });
        expect(second.asked).toEqual([SECOND]);
        expect(groqScore(again.scores).notMarked).toEqual([THIRD]);
    });

    it('never limits a reader that costs nothing, and reads it again every time', async () => {
        const { dir } = drawn(WORLD), free = rules();
        await runExam(WORLD, dir, [free.reader], { ...quiet(), ...noSleep(), limit: 0, maxTokens: 0 });
        await runExam(WORLD, dir, [free.reader], { ...quiet(), ...noSleep(), limit: 0, maxTokens: 0 });
        expect(free.asked).toEqual([...IDS, ...IDS]);
        expect(existsSync(join(dir, 'answers'))).toBe(false);
    });
});

describe('the run', () => {
    it('saves the scanner by file fingerprint and reads each file once', async () => {
        const { dir } = drawn(WORLD);
        await runExam(WORLD, dir, [rules().reader], { ...quiet(), ...noSleep() });
        await runExam(WORLD, dir, [rules().reader], { ...quiet(), ...noSleep() });
        expect(vi.mocked(readSources).mock.calls.length).toBe(3);
        expect(readdirSync(join(dir, 'scans')).sort()).toEqual(WORLD.papers.map(p => `${SCAN_REVISION}-${sha(`drawn ${p.id}`)}.json`).sort());
    });

    it('scans again and asks the model again when the scanner changed', async () => {
        const { dir } = drawn(WORLD), scan = (id: string) => join(dir, 'scans', `${SCAN_REVISION}-${sha(`drawn ${id}`)}.json`);
        await runExam(WORLD, dir, [model().reader], { ...quiet(), ...noSleep() });
        for (const id of IDS) {
            expect(JSON.parse(readFileSync(scan(id), 'utf8')).scanRevision).toBe(SCAN_REVISION);
            expect(JSON.parse(readFileSync(answerFile(dir, id), 'utf8')).scanRevision).toBe(SCAN_REVISION);
        }
        // Make every saved file look as an earlier scanner left it: the scan under its fingerprint alone, the answer with no
        // scanner named, and one answer from a scanner of another revision.
        for (const id of IDS) {
            const { sha256, sources } = JSON.parse(readFileSync(scan(id), 'utf8'));
            writeFileSync(join(dir, 'scans', `${sha(`drawn ${id}`)}.json`), JSON.stringify({ sha256, sources }));
            renameSync(scan(id), join(dir, 'scans', `scan-0-${sha(`drawn ${id}`)}.json`));
            const { scanRevision, ...saved } = JSON.parse(readFileSync(answerFile(dir, id), 'utf8'));
            writeFileSync(answerFile(dir, id), JSON.stringify(id === THIRD ? { ...saved, scanRevision: `${scanRevision}-old` } : saved));
        }
        vi.mocked(readSources).mockClear();
        const again = model();
        await runExam(WORLD, dir, [again.reader], { ...quiet(), ...noSleep() });
        expect(vi.mocked(readSources).mock.calls.length).toBe(3);
        expect(again.asked).toEqual(IDS);
    });

    it('scans again when a saved scan is not the shape a scan has', async () => {
        const { dir } = drawn(WORLD);
        await runExam(WORLD, dir, [rules().reader], { ...quiet(), ...noSleep() });
        const scan = (id: string) => join(dir, 'scans', `${SCAN_REVISION}-${sha(`drawn ${id}`)}.json`), good = JSON.parse(readFileSync(scan(FIRST), 'utf8'));
        writeFileSync(scan(FIRST), JSON.stringify({ ...good, sources: { ...good.sources, seconds: undefined } }));
        writeFileSync(scan(SECOND), JSON.stringify({ ...good, sha256: sha(`drawn ${SECOND}`), sources: { ...good.sources, scan: [{ page: 1, cells: [1, 2] }] } }));
        writeFileSync(scan(THIRD), 'null');
        vi.mocked(readSources).mockClear();
        const { scores } = await runExam(WORLD, dir, [rules().reader], { ...quiet(), ...noSleep() });
        expect(vi.mocked(readSources).mock.calls.length).toBe(3);
        expect(scores[0].notMarked).toEqual([]);
        for (const id of IDS) expect(JSON.parse(readFileSync(scan(id), 'utf8')).sources.seconds).toEqual({ text: 0.5, scan: 1.5 });
    });

    it('counts a paper it could not scan, and marks it for no reader', async () => {
        const { dir } = drawn(WORLD, p => p.id === SECOND ? `broken ${p.id}` : `drawn ${p.id}`), { said, say } = quiet(), { reader, asked } = model();
        const { scores } = await runExam(WORLD, dir, [reader], { say, ...noSleep() });
        expect(asked).toEqual([FIRST, THIRD]);
        expect(groqScore(scores).notMarked).toEqual([SECOND]);
        expect(said.join('\n')).toMatch(/1 of 3 papers could not be scanned/);
        expect(readdirSync(join(dir, 'scans'))).toHaveLength(2);
        const json = readdirSync(join(dir, 'results')).find(name => name.endsWith('.json'))!;
        expect(JSON.parse(readFileSync(join(dir, 'results', json), 'utf8'))).toMatchObject({ scanFailed: 1, scanFailedPapers: [SECOND] });
    });

    it('reports a staging folder left by a draw that did not finish, and leaves it there', async () => {
        const { root, dir } = drawn(WORLD), { said, say } = quiet();
        mkdirSync(join(root, '.a-drawing-x1y2z3'));
        mkdirSync(join(root, '.b-drawing-other'));
        await runExam(WORLD, dir, [rules().reader], { say, ...noSleep() });
        const report = said.filter(line => /drawing-/.test(line));
        expect(report).toHaveLength(1);
        expect(report[0]).toContain('.a-drawing-x1y2z3');
        expect(report[0]).not.toContain('.b-drawing-other');
        expect(existsSync(join(root, '.a-drawing-x1y2z3'))).toBe(true);
    });

    it('writes the table and the scores into the set folder', async () => {
        const { dir } = drawn(WORLD);
        const { table, scores } = await runExam(WORLD, dir, [rules().reader, model().reader], { ...quiet(), ...noSleep() });
        const files = readdirSync(join(dir, 'results')).sort();
        expect(files).toHaveLength(2);
        expect(files[0].replace(/\.json$/, '')).toBe(files[1].replace(/\.md$/, ''));
        expect(readFileSync(join(dir, 'results', files[1]), 'utf8')).toBe(table);
        expect(JSON.parse(readFileSync(join(dir, 'results', files[0]), 'utf8')).scores).toEqual(scores);
        expect(table).toContain(`# Exam results, set A`);
    });

    it('says set B is for the end of a milestone, and adds a line for every run', async () => {
        const world: World = { ...WORLD, set: 'B' }, { dir } = drawn(world), { said, say } = quiet();
        await runExam(world, dir, [rules().reader, model().reader], { say, ...noSleep() });
        await runExam(world, dir, [rules().reader, model().reader], { say, ...noSleep() });
        expect(said.filter(line => line === 'Set B is for the end of a milestone.')).toHaveLength(2);
        const runs = readFileSync(join(dir, 'runs.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
        expect(runs).toHaveLength(2);
        for (const run of runs) expect(run).toEqual({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), commit: expect.stringMatching(/^([0-9a-f]{7,}|unknown)$/), promptRevision: 'paper-test' });
    });

    it('adds no such line for set A', async () => {
        const { dir } = drawn(WORLD), { said, say } = quiet();
        await runExam(WORLD, dir, [rules().reader], { say, ...noSleep() });
        expect(existsSync(join(dir, 'runs.jsonl'))).toBe(false);
        expect(said).not.toContain('Set B is for the end of a milestone.');
    });
});

describe('the keys', () => {
    it('loads only the two Groq keys from the file, and nothing else', () => {
        const root = mkdtempSync(join(tmpdir(), 'fg-exam-run-')), file = join(root, 'made-up.env');
        folders.push(root);
        writeFileSync(file, 'GROQ_API_KEY=made-up-one\nGROQ_API_KEY2=made-up-two\nGROQ_API_KEY3=made-up-three\nDATABASE_URL=postgres://made-up\nSUPABASE_SERVICE_ROLE_KEY=made-up\n');
        const env: Record<string, string | undefined> = { GROQ_API_KEY: 'from-the-shell', OTHER: 'kept' };
        expect(loadExamKeys(file, env).sort()).toEqual(['GROQ_API_KEY', 'GROQ_API_KEY2']);
        expect(env).toEqual({ GROQ_API_KEY: 'made-up-one', GROQ_API_KEY2: 'made-up-two', OTHER: 'kept' });
    });

    it('loads none from a file without them, or no file, and drops any the shell had', () => {
        const root = mkdtempSync(join(tmpdir(), 'fg-exam-run-')), file = join(root, 'empty.env');
        folders.push(root);
        writeFileSync(file, '');
        const env: Record<string, string | undefined> = { GROQ_API_KEY: 'from-the-shell', GROQ_API_KEY2: 'from-the-shell' };
        expect(loadExamKeys(file, env)).toEqual([]);
        expect(env).toEqual({});
        expect(loadExamKeys(join(root, 'no-such.env'), env)).toEqual([]);
    });
});

describe('the line a stopped run prints', () => {
    it('prints a refusal as given', () => {
        expect(stoppedLine(new Error('EXAM_NOT_DRAWN: /made/up'))).toBe('EXAM_NOT_DRAWN: /made/up');
    });

    it('names any other error by its kind only, never by its message', () => {
        const secret = 'provider said: bad key gsk_madeup123 at /Users/someone/.env';
        expect(stoppedLine(new Error(secret))).toBe('The exam stopped: Error');
        expect(stoppedLine(new TypeError(secret))).toBe('The exam stopped: TypeError');
        expect(stoppedLine(secret)).toBe('The exam stopped: something that is not an error was thrown');
    });

    it('names an unavailable model by its code, and only when the code is a code', () => {
        expect(stoppedLine(new InterpreterUnavailable('PROVIDER_HTTP_503'))).toBe('The exam stopped: InterpreterUnavailable PROVIDER_HTTP_503');
        expect(stoppedLine(new InterpreterUnavailable('words a gateway sent back'))).toBe('The exam stopped: InterpreterUnavailable (its code is not a code)');
    });
});

describe('the exam command', () => {
    const script = fileURLToPath(new URL('../../scripts/exam.mjs', import.meta.url)), checkout = fileURLToPath(new URL('../..', import.meta.url));
    // Run with an empty key file and no Groq key in its environment, so it can never call a model; from an empty folder unless told.
    function run(env: Record<string, string>, ...args: string[]) { return runIn(undefined, env, ...args); }
    function runIn(from: string | undefined, env: Record<string, string>, ...args: string[]) {
        const cwd = mkdtempSync(join(tmpdir(), 'fg-exam-run-'));
        folders.push(cwd);
        writeFileSync(join(cwd, 'empty.env'), '');
        const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GROQ_'))) as NodeJS.ProcessEnv;
        const result = spawnSync(process.execPath, ['--conditions=react-server', script, ...args], { cwd: from ?? cwd, env: { ...clean, EXAM_ENV: join(cwd, 'empty.env'), ...env }, encoding: 'utf8', timeout: 30_000 });
        return { status: result.status, said: result.stderr + result.stdout };
    }
    // Set A drawn without Chrome: every file is words, which is no paper, except one photo that starts like a JPEG and is not one.
    const photo = SET_A.papers.find(p => p.format === 'photo')!.id;
    const notAPicture = (p: Paper) => p.id === photo ? Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('not a picture '.repeat(80))]) : `drawn ${p.id}`;

    it('ends with the run\'s own exit code when the scanner never started and cannot be stopped', () => {
        // From an empty folder the scanner's language model cannot be found, so its worker never starts and stopping it throws.
        const { root } = drawn(SET_A, notAPicture), { status, said } = run({ EXAM_DIR: root }, '--reader', 'rules');
        expect(status).toBe(0);
        expect(said).toMatch(/41 of 41 papers could not be scanned/);
        expect(said).toContain('# Exam results, set A');
        expect(said).not.toMatch(/\n\s+at /);
    }, 60_000);

    it('ends when a scan fails in a running scanner, which leaves its worker running', () => {
        // From the checkout the scanner starts, fails on the photo, and drops a worker that still runs.
        const { root } = drawn(SET_A, notAPicture), { status, said } = runIn(checkout, { EXAM_DIR: root }, '--reader', 'rules');
        expect(status).toBe(0);
        expect(said).toMatch(/41 of 41 papers could not be scanned/);
        expect(said).toContain('# Exam results, set A');
    }, 60_000);

    it('prints only the kind of an error that is not a refusal', () => {
        // A results folder that is a file makes writing the results fail with a message that names a path.
        const { root, dir } = drawn(SET_A);
        writeFileSync(join(dir, 'results'), '');
        const { status, said } = run({ EXAM_DIR: root }, '--reader', 'rules');
        expect(status).toBe(1);
        expect(said).toMatch(/^The exam stopped: Error$/m);
        expect(said).not.toContain(dir);
        expect(said).not.toMatch(/EEXIST|ENOTDIR/);
    }, 60_000);

    it('refuses an empty EXAM_DIR', () => {
        expect(Object.values(run({ EXAM_DIR: '' }, '--reader', 'rules'))).toEqual([1, expect.stringMatching(/EXAM_DIR is empty/)]);
    }, 40_000);

    it('says why it will not mark a set that was never drawn, and that Groq is left out without a key', () => {
        const dir = mkdtempSync(join(tmpdir(), 'fg-exam-run-'));
        folders.push(dir);
        const { status, said } = run({ EXAM_DIR: dir });
        expect(status).toBe(1);
        expect(said).toMatch(/Groq is left out/);
        expect(said).toMatch(/EXAM_NOT_DRAWN: /);
        expect(run({ EXAM_DIR: dir }, '--reader', 'rules').said).not.toMatch(/Groq/);
    }, 60_000);

    it('refuses what it does not know', () => {
        for (const args of [['--reader', 'opus'], ['--set', 'c'], ['--limit', 'many'], ['mark']]) expect(Object.values(run({}, ...args))).toEqual([1, expect.stringMatching(/^Use: pnpm exam/m)]);
    }, 120_000);
});
