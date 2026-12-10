import { afterAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { stopOcr } from '../../lib/interpretation/ocr';
import { readPdf } from '../../lib/interpretation/pdf';
import type { PaperSources } from '../../lib/papers/contract';
import { readSources } from '../../lib/papers/sources';
import { holds } from '../../lib/papers/values';

afterAll(() => stopOcr());

// Small pages in large type, so the scanner reads each one in a moment.
const SIZE: [number, number] = [300, 120];
type Words = [label: string, value: string];
const INVOICE: Words = ['Invoice No', 'INV-77'], TOTAL: Words = ['Total (RM)', '1,311.66'];

const print = (page: PDFPage, font: PDFFont, [label, value]: Words) => {
    page.drawText(label, { x: 20, y: 60, size: 16, font });
    page.drawText(value, { x: 170, y: 60, size: 16, font });
};
/** A PDF with a text layer, one page for each pair of words. */
async function textPdf(...pages: Words[]): Promise<Uint8Array> {
    const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
    for (const words of pages) print(pdf.addPage(SIZE), font, words);
    return new Uint8Array(await pdf.save());
}
/** One page as a picture, rendered at 300 dpi to PNG. */
async function picture(words: Words): Promise<Uint8Array> {
    const pdf = await readPdf(await textPdf(words));
    try { return await pdf.render(1, 300 / 72) as Uint8Array; } finally { await pdf.close(); }
}
// pdf.js draws on @napi-rs/canvas in Node, and that canvas also writes JPEG, so the test needs no package of its own.
type Canvas = {
    loadImage(bytes: Uint8Array): Promise<{ width: number; height: number }>;
    createCanvas(width: number, height: number): {
        getContext(kind: '2d'): { fillStyle: string; fillRect(x: number, y: number, w: number, h: number): void; drawImage(image: unknown, x: number, y: number): void };
        toBuffer(type: 'image/jpeg', quality: number): Uint8Array;
    };
};
const canvas = createRequire(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))('@napi-rs/canvas') as Canvas;
/** One page as a phone or scanner gives it: a JPEG. */
async function photo(words: Words): Promise<Uint8Array> {
    const image = await canvas.loadImage(await picture(words)), out = canvas.createCanvas(image.width, image.height), context = out.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, image.width, image.height);
    context.drawImage(image, 0, 0);
    return new Uint8Array(out.toBuffer('image/jpeg', 90));
}

it("reads the text layer and, separately, the scanner's view of the same pages", async () => {
    // White words on the first page are in the text layer, where nobody sees them; the scanner must not see them either.
    const pdf = await PDFDocument.load(await textPdf(INVOICE, TOTAL)), font = await pdf.embedFont(StandardFonts.Helvetica);
    pdf.getPage(0).drawText('Approved', { x: 20, y: 20, size: 16, font, color: rgb(1, 1, 1) });
    const bytes = new Uint8Array(await pdf.save()), started = performance.now(), read = await readSources(bytes), wall = (performance.now() - started) / 1000;
    expect(read.text).toEqual([{ page: 1, cells: INVOICE }, { page: 1, cells: ['Approved'] }, { page: 2, cells: TOTAL }]);
    for (const lines of [read.text!, read.scan]) {
        expect(holds(lines, 'number', 'INV-77')).toBe(true);
        expect(holds(lines, 'total', '131166')).toBe(true);
        expect(lines.filter(line => holds([line], 'total', '131166')).map(line => line.page)).toEqual([2]);
    }
    expect(read.scan.some(line => line.cells.join(' ').includes('Approved'))).toBe(false);
    // Each side has its own clock: reading the text layer takes a moment, and the scanner reads two pictures twice each.
    // Neither clock counts the other side, so together they never run past the whole call (each is rounded to the millisecond).
    expect(read.seconds.text).toBeGreaterThanOrEqual(0);
    expect(read.seconds.text).toBeLessThan(read.seconds.scan);
    expect(read.seconds.text + read.seconds.scan).toBeLessThanOrEqual(wall + 0.005);
}, 120_000);

it('keeps a word whole where its runs touch, and keeps the space at a real gap', async () => {
    // Chrome writes a ligature ("fi") as a run of its own that touches its neighbours. pdf.js joins touching runs of one font
    // by itself, so here the middle run is set in another font, which pdf.js keeps apart in the same way.
    const pdf = await PDFDocument.create(), page = pdf.addPage(SIZE);
    const plain = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const runs = (y: number, gap: number, parts: [string, PDFFont][]) => parts.reduce((x, [text, font]) => {
        page.drawText(text, { x, y, size: 16, font });
        return x + font.widthOfTextAtSize(text, 16) + gap;
    }, 20);
    runs(80, 0, [['Scienti', plain], ['fi', bold], ['c', plain]]);
    // A fifth of the type's height: narrower than a space, and still a gap between two words.
    runs(40, 16 * 0.2, [['Pipit', plain], ['Kaca', bold]]);
    const { text } = await readSources(new Uint8Array(await pdf.save()));
    expect(text).toEqual([{ page: 1, cells: ['Scientific'] }, { page: 1, cells: ['Pipit Kaca'] }]);
}, 60_000);

it('has no text layer for a picture', async () => {
    const read = await readSources(await picture(INVOICE));
    expect(read.text).toBeNull();
    expect(holds(read.scan, 'number', 'INV-77')).toBe(true);
}, 60_000);

it('has no text layer for a photo, which is a JPEG', async () => {
    const jpeg = await photo(INVOICE);
    expect([...jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const read = await readSources(jpeg);
    expect(read.text).toBeNull();
    expect(holds(read.scan, 'number', 'INV-77')).toBe(true);
}, 60_000);

describe('a PDF with one text page and one scanned page', () => {
    // Page 1 has a text layer and a small JPEG logo. Page 2 is one JPEG, stored at full size on a page so small that
    // rendering it at 300 dpi gives letters a few pixels high: only the stored picture can be read.
    async function halfScanned(): Promise<Uint8Array> {
        const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
        const logo = await pdf.embedJpg(await photo(TOTAL)), scan = await pdf.embedJpg(await photo(TOTAL)), first = pdf.addPage(SIZE);
        print(first, font, INVOICE);
        first.drawImage(logo, { x: 270, y: 105, width: 20, height: 8 });
        pdf.addPage([30, 12]).drawImage(scan, { x: 0, y: 0, width: 30, height: 12 });
        return new Uint8Array(await pdf.save());
    }
    let read: Promise<PaperSources> | undefined;
    const halfRead = () => read ??= halfScanned().then(readSources);

    it('has no text layer when one page is a scan', async () => {
        expect((await halfRead()).text).toBeNull();
    }, 120_000);

    it('reads a page that is one JPEG as stored, and a text page with a picture on it as the whole page', async () => {
        const { scan } = await halfRead();
        expect(holds(scan.filter(line => line.page === 1), 'number', 'INV-77')).toBe(true);
        expect(holds(scan.filter(line => line.page === 2), 'total', '131166')).toBe(true);
    }, 120_000);
});

it('refuses other files', async () => {
    await expect(readSources(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]))).rejects.toThrow('NOT_A_PAPER');
});
