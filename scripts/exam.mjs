// The exam: made-up finance papers with an answer key. `pnpm exam draw --set a|b [--again]` draws a set's papers into
// EXAM_DIR (default .local/exam), with the installed Google Chrome unless CHROME names another. `pnpm exam` marks the drawn
// set (A unless --set b) with the rules and, when the file in EXAM_ENV (default .env) holds a Groq key, with Groq too.
// `--reader rules` leaves every model out, and `--limit n` asks a model for n papers only, for a first try.
import './ai-runtime-03.mjs';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const USAGE = 'Use: pnpm exam [--set a|b] [--reader rules] [--limit n], or pnpm exam draw --set a|b [--again]';
const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const args = process.argv.slice(2), [command] = args, option = name => args[args.indexOf(name) + 1];

if (command === 'draw') {
    const set = args.includes('--set') ? String(option('--set')).toLowerCase() : '';
    if (set !== 'a' && set !== 'b') { console.error(USAGE); process.exit(1); }
    // An empty EXAM_DIR would draw into the folder the command runs in.
    if (process.env.EXAM_DIR !== undefined && !process.env.EXAM_DIR.trim()) { console.error('EXAM_DIR is empty. Leave it unset for .local/exam, or name a folder.'); process.exit(1); }
    const dir = resolve(process.env.EXAM_DIR ?? '.local/exam', set);
    // A drawn set is what the readers are marked on, so it is drawn again only on purpose, and so is anything else in its place.
    if (existsSync(dir) && readdirSync(dir).length > 0 && !args.includes('--again')) { console.error(`${dir} already holds set ${set.toUpperCase()} or something else. Add --again to draw it again.`); process.exit(1); }
    const chrome = process.env.CHROME ?? DEFAULT_CHROME;
    if (!existsSync(chrome)) { console.error(`No Chrome at ${chrome}. Set CHROME to a Chrome or Chromium executable.`); process.exit(1); }
    const world = set === 'a' ? (await import('../exam/set-a.ts')).SET_A : (await import('../exam/set-b.ts')).SET_B;
    const { renderSet } = await import('../exam/render.ts');
    const started = Date.now(), manifest = await renderSet(world, dir, chrome);
    const bytes = manifest.files.reduce((n, f) => n + f.bytes, 0);
    console.log(`Drew set ${manifest.set}: ${manifest.files.length} papers (${(bytes / 1e6).toFixed(1)} MB), bank.csv and manifest.json in ${dir}, in ${Math.round((Date.now() - started) / 1000)} s with ${manifest.chrome} at ${manifest.commit}.`);
} else if (command === undefined || command.startsWith('--')) {
    const given = {};
    for (let i = 0; i < args.length; i += 2) {
        const [name, value] = [args[i], args[i + 1]];
        if (!['--set', '--reader', '--limit'].includes(name) || value === undefined || name in given) { console.error(USAGE); process.exit(1); }
        given[name] = value;
    }
    const set = (given['--set'] ?? 'a').toLowerCase(), reader = given['--reader'], limit = given['--limit'];
    if ((set !== 'a' && set !== 'b') || (reader !== undefined && reader !== 'rules') || (limit !== undefined && !/^[1-9]\d*$/.test(limit))) { console.error(USAGE); process.exit(1); }
    if (process.env.EXAM_DIR !== undefined && !process.env.EXAM_DIR.trim()) { console.error('EXAM_DIR is empty. Leave it unset for .local/exam, or name a folder.'); process.exit(1); }
    const dir = resolve(process.env.EXAM_DIR ?? '.local/exam', set), keyFile = resolve(process.env.EXAM_ENV ?? '.env');
    const { loadExamKeys, runExam, stoppedLine } = await import('../exam/run.ts');
    const { rulesReader } = await import('../lib/papers/rules-reader.ts');
    const readers = [rulesReader];
    if (reader !== 'rules') {
        // Only the two Groq keys are read from the file, and nothing of it is ever printed.
        if (loadExamKeys(keyFile).length) readers.push((await import('../lib/server/papers/groq-reader.ts')).groqReader());
        else console.log(`Groq is left out: ${keyFile} holds neither GROQ_API_KEY nor GROQ_API_KEY2. The rules still run.`);
    }
    const world = set === 'a' ? (await import('../exam/set-a.ts')).SET_A : (await import('../exam/set-b.ts')).SET_B;
    try {
        const { table } = await runExam(world, dir, readers, { limit: limit === undefined ? undefined : Number(limit) });
        console.log(table);
    } catch (error) {
        // A refusal is printed as its code and reason, as given; any other error by its kind only, never its message.
        console.error(stoppedLine(error));
        process.exitCode = 1;
    } finally {
        // The scanner keeps a worker running. Stopping it may fail (a worker that never started), and that changes nothing.
        try { await (await import('../lib/interpretation/ocr.ts')).stopOcr(); } catch { /* nothing left to stop */ }
    }
    // A worker the scanner dropped after an error is still running and would keep the command alive, so the command ends
    // itself, once what it printed has gone out. Results are written synchronously and each model call awaits its own record.
    await Promise.all([process.stdout, process.stderr].map(stream => new Promise(done => stream.write('', done))));
    process.exit(process.exitCode ?? 0);
} else {
    console.error(USAGE);
    process.exitCode = 1;
}
