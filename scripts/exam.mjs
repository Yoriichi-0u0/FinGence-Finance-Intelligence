// The exam: made-up finance papers with an answer key. `pnpm exam draw --set a|b [--again]` draws a set's papers into
// EXAM_DIR (default .local/exam), with the installed Google Chrome unless CHROME names another. Marking comes later.
import './ai-runtime-03.mjs';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const USAGE = 'Use: pnpm exam draw --set a|b [--again]';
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
} else {
    console.error(USAGE);
    process.exitCode = 1;
}
