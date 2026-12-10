/**
 * A paper's file into text lines, read twice and kept apart: once from the PDF's own text layer, and once by the scanner
 * (OCR) from a picture of every page. Readers are scored on what each side sees, so neither side borrows from the other.
 */
import { isImage, ocrWords } from '../interpretation/ocr';
import { isPdf, readPdf } from '../interpretation/pdf';
import { textLines, type Word } from '../interpretation/positioned';
import type { PaperSources, TextLine } from './contract';

/** About 300 dpi: the scale a page is rendered at when there is no stored scan of it to read. */
const SCAN_SCALE = 300 / 72;
const secondsSince = (start: number) => Math.round(performance.now() - start) / 1000;

/**
 * Runs of text that touch, joined as written. Chrome writes a ligature ("fi") as a run of its own between the rest of its word,
 * and placing words always puts a space between two runs, so "Scienti", "fi", "c" would read "Scienti fi c". Two runs join
 * when they follow each other on one page, on the same baseline within a fifth of their height, with a gap or overlap of at
 * most a tenth of their height, and with no space at the join. Anything further apart stays two words.
 */
function touching(words: Word[]): Word[] {
    const out: Word[] = [];
    for (const word of words) {
        const last = out.at(-1), height = Math.min(word.y1 - word.y0, last ? last.y1 - last.y0 : 0);
        if (last && last.page === word.page && Math.abs(word.y1 - last.y1) <= height * 0.2 && Math.abs(word.x0 - last.x1) <= height * 0.1 && !/\s$/.test(last.text) && !/^\s/.test(word.text))
            out[out.length - 1] = { ...last, text: last.text + word.text, x1: Math.max(last.x1, word.x1), y0: Math.min(last.y0, word.y0), y1: Math.max(last.y1, word.y1) };
        else out.push(word);
    }
    return out;
}

/** The PDF's own text, or null for a picture and for a PDF with any page that has none: nobody reads half a paper. */
async function ownText(bytes: Uint8Array): Promise<TextLine[] | null> {
    if (!isPdf(bytes)) return null;
    const pdf = await readPdf(bytes);
    try { return pdf.pages.some(p => p.scanned) ? null : textLines(touching(pdf.pages.flatMap(p => p.words))); } finally { await pdf.close(); }
}

/** What the scanner reads from a picture of each page: the stored image when a page without text is one JPEG, otherwise the page rendered at 300 dpi. */
async function scanned(bytes: Uint8Array): Promise<TextLine[]> {
    if (isImage(bytes)) return textLines((await ocrWords(bytes, 1)).words);
    const pdf = await readPdf(bytes), words: Word[] = [];
    try {
        for (const page of pdf.pages) {
            // A text page that carries one JPEG (a logo) is not a scan: its stored image would be the logo alone.
            const picture = (page.scanned ? await pdf.image(page.number) : null) ?? await pdf.render(page.number, SCAN_SCALE);
            if (!picture) throw new Error(`SCAN_FAILED: page ${page.number} could not be drawn for the scanner`);
            words.push(...(await ocrWords(picture, page.number)).words);
        }
    } finally { await pdf.close(); }
    return textLines(words);
}

/** Both views of a PDF, PNG or JPEG, read one after the other with a clock each. Any other file is refused with `NOT_A_PAPER`. */
export async function readSources(bytes: Uint8Array): Promise<PaperSources> {
    if (!isPdf(bytes) && !isImage(bytes)) throw new Error('NOT_A_PAPER');
    let start = performance.now();
    const text = await ownText(bytes), seconds = { text: secondsSince(start), scan: 0 };
    start = performance.now();
    const scan = await scanned(bytes);
    seconds.scan = secondsSince(start);
    return { text, scan, seconds };
}
