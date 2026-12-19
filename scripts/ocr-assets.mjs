/**
 * Puts the files browser OCR loads (tesseract.js: its worker, its engine and the English model) where the app itself serves
 * them, /ocr/, so a visitor's browser never runs a script from another host. next.config.ts calls this whenever Next starts
 * or builds. The copies come from the installed packages, whose versions and hashes the lockfile pins, and are not in Git.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const root = dirname(import.meta.dirname);
export function ocrAssets(to = join(root, 'public', 'ocr')) {
    const own = createRequire(join(root, 'package.json')), engine = dirname(own.resolve('tesseract.js/package.json'));
    const core = dirname(createRequire(join(engine, 'package.json')).resolve('tesseract.js-core/package.json')), english = dirname(own.resolve('@tesseract.js-data/eng/package.json'));
    // The browser picks one engine file, by what its processor can do.
    const files = [
        join(engine, 'dist', 'worker.min.js'), ...['', '-simd', '-relaxedsimd'].map(kind => join(core, `tesseract-core${kind}-lstm.wasm.js`)),
        join(english, '4.0.0_best_int', 'eng.traineddata.gz'),
    ].map(from => ({ from, to: join(to, from.split(/[\\/]/).at(-1)) }));
    mkdirSync(to, { recursive: true });
    for (const f of files) if (!existsSync(f.to) || statSync(f.to).size !== statSync(f.from).size) copyFileSync(f.from, f.to);
    return files;
}
