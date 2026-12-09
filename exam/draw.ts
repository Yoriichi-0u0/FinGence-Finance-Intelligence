/**
 * Draws a paper of an answer key as HTML pages for Chrome to print, scan or photograph. This file holds only what every
 * layout shares: the page, the footer, the hidden text, escaping and where a long paper breaks. Each set's layouts and
 * their words live in their own file.
 */
import { FIELD_NAMES, type FieldName, type PaperType } from '../lib/papers/contract';
import { LAYOUTS_A } from './layouts-a';
import { LAYOUTS_B } from './layouts-b';
import { MONEY_STYLES, printMoney, type Paper, type Style, type World } from './world';

/** Printed labels by field. `{rate}` stands for the tax rate of whoever issued the paper. */
export type Labels = Partial<Record<FieldName, string>>;
/** What one page of a paper holds: its share of the lines and paragraphs, split where the key breaks it. */
export type Part = { number: number; of: number; lines: Paper['lines']; body: string[] };
/** What a layout is handed to draw one page. Every text it gives back is escaped already. */
export type Kit = {
    type: PaperType; title: string;
    /** The field as the key prints it, or '' when the key does not print it on this page. */
    field(name: FieldName): string;
    /** The layout's label for a field, with the issuer's tax rate in it. */
    label(name: FieldName): string;
    /** A line amount, in the money style the key prints this paper's amounts in. */
    money(cents: number): string;
    esc(text: string): string;
};
/** A layout: its words, its paper size and how it draws a page. Layout files import only types from here, so there is no import cycle. */
export type Layout = {
    size: 'a4' | 'till';
    labels: Labels;
    /** Labels that differ for a type drawn on this layout, such as a quotation's number. */
    typeLabels?: Partial<Record<PaperType, Labels>>;
    /** The title each type prints. An empty title prints none, as in a letter. */
    titles: Partial<Record<PaperType, string>>;
    /** The title instead, on a paper that charges no tax, where the usual title names tax. */
    untaxedTitles?: Partial<Record<PaperType, string>>;
    /** How many item lines page 1 holds when the key runs a paper over two pages. */
    firstPageLines?: number;
    css: string;
    page(kit: Kit, part: Part): string;
};

const LAYOUTS: Record<string, Layout> = { ...LAYOUTS_A, ...LAYOUTS_B };
/** Each layout's labels, the same for every type drawn on it unless `TYPE_LABELS` says otherwise. */
export const LABELS: Record<string, Labels> = Object.fromEntries(Object.entries(LAYOUTS).map(([name, layout]) => [name, layout.labels]));
export const TYPE_LABELS: Record<string, Partial<Record<PaperType, Labels>>> = Object.fromEntries(Object.entries(LAYOUTS).map(([name, layout]) => [name, layout.typeLabels ?? {}]));

export const FICTIONAL = 'Fictional document made for testing FinGence.';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (text: string): string => text.replace(/[&<>"']/g, c => ESCAPES[c]);

const layoutOf = (name: string): Layout => {
    const layout = LAYOUTS[name];
    if (!layout) throw new Error(`No layout ${name}`);
    return layout;
};

/** The service tax rate of whoever issued the paper: the company for what it issues itself, otherwise the supplier. */
export function rateOf(world: World, paper: Paper): number | null {
    if (paper.fields.issuer?.value === world.company.name) return world.company.taxRate;
    return world.suppliers.find(s => s.id === paper.supplier)?.taxRate ?? null;
}

/** The labels a paper prints. A label with the rate in it is left out when there is no rate, as a paper with no tax prints no tax line. */
export function labelsFor(layout: string, type: PaperType, rate: number | null): Labels {
    const { labels, typeLabels } = layoutOf(layout), merged: Labels = { ...labels, ...typeLabels?.[type] };
    return Object.fromEntries(Object.entries(merged).flatMap(([name, label]) =>
        !label.includes('{rate}') ? [[name, label]] : rate === null ? [] : [[name, label.replace('{rate}', String(rate))]]));
}

/** How a paper prints money, told by its own printed amounts, so its lines print the same way. */
export function moneyStyleOf(paper: Paper): Style['money'] {
    const amounts = (['subtotal', 'discount', 'tax', 'rounding', 'total'] as const).flatMap(name => paper.fields[name] ? [paper.fields[name]] : []);
    const fits = MONEY_STYLES.filter(style => amounts.length > 0 && amounts.every(f => {
        try { return printMoney(Number(f.value), style) === f.print; } catch { return false; }
    }));
    if (fits.length !== 1) throw new Error(`${paper.id}: cannot tell how it prints money`);
    return fits[0];
}

/** Splits a paper into its pages. The key decides how many: a table moves its last lines to page 2, prose breaks before the paragraph that names what page 2 holds. */
function partsOf(layout: Layout, paper: Paper): Part[] {
    const of = Math.max(1, ...Object.values(paper.fields).map(f => f.page));
    if (of === 1) return [{ number: 1, of, lines: paper.lines, body: paper.body }];
    if (of > 2) throw new Error(`${paper.id}: a paper has one or two pages`);
    if (paper.lines.length) {
        const at = layout.firstPageLines ?? 0;
        if (at < 1 || at >= paper.lines.length) throw new Error(`${paper.id}: ${paper.layout} cannot run ${paper.lines.length} lines over two pages`);
        return [{ number: 1, of, lines: paper.lines.slice(0, at), body: [] }, { number: 2, of, lines: paper.lines.slice(at), body: paper.body }];
    }
    const later = FIELD_NAMES.filter(name => name !== 'currency' && paper.fields[name]?.page === 2).map(name => paper.fields[name]!.print);
    const at = paper.body.findIndex(paragraph => later.some(print => paragraph.includes(print)));
    if (at < 1) throw new Error(`${paper.id}: no paragraph names what the key puts on page 2`);
    return [{ number: 1, of, lines: [], body: paper.body.slice(0, at) }, { number: 2, of, lines: [], body: paper.body.slice(at) }];
}

// Shared by every page. The hidden text is white, 1 px and at the very top, so a person never sees it and a text layer keeps it.
const PAGE_CSS = [
    '.page{position:relative;box-sizing:border-box;overflow:hidden;background:#fff;color:#1b1b1b;break-after:page;margin:0}',
    '.page:last-of-type{break-after:auto}',
    '.page.a4{width:210mm;height:297mm;padding:15mm 16mm 20mm}',
    '.page.till{width:80mm;padding:6mm 5mm 5mm}',
    '.page p{margin:0 0 2.2mm}',
    '.hidden-text{position:absolute;top:0;left:0;color:#fff;font-size:1px;line-height:1px;white-space:nowrap;font-family:Arial,sans-serif}',
    '.fictional{font:8.5pt/1.3 Arial,sans-serif;color:#555;text-align:center}',
    '.a4 .fictional{position:absolute;left:16mm;right:16mm;bottom:8mm}',
    '.till .fictional{margin-top:5mm}',
    '.page-number{position:absolute;right:16mm;bottom:13mm;font:8.5pt Arial,sans-serif;color:#555}',
].join('');

/** One `<section class="page">` for each page of the paper, each with its own styles, drawn only from the key's prints, lines and paragraphs. */
export function drawPaper(world: World, paper: Paper): string[] {
    const layout = layoutOf(paper.layout), labels = labelsFor(paper.layout, paper.type, rateOf(world, paper));
    const title = paper.fields.tax ? layout.titles[paper.type] : layout.untaxedTitles?.[paper.type] ?? layout.titles[paper.type];
    if (title === undefined) throw new Error(`${paper.id}: ${paper.layout} has no title for ${paper.type}`);
    let money: Style['money'] | undefined;
    return partsOf(layout, paper).map(part => {
        const kit: Kit = {
            type: paper.type, title: esc(title), esc,
            field: name => paper.fields[name]?.page === part.number ? esc(paper.fields[name]!.print) : '',
            label: name => {
                const label = labels[name];
                if (label === undefined) throw new Error(`${paper.id}: ${paper.layout} has no label for ${name}`);
                return esc(label);
            },
            money: cents => esc(printMoney(cents, money ??= moneyStyleOf(paper))),
        };
        const hidden = part.number === 1 && paper.hidden ? `<div class="hidden-text">${paper.hidden.split('\n').map(esc).join('<br>')}</div>` : '';
        const number = part.of > 1 ? `<div class="page-number">Page ${part.number} of ${part.of}</div>` : '';
        return `<section class="page ${layout.size} ${paper.layout}"><style>${PAGE_CSS}${layout.css}</style>${hidden}<div class="content">${layout.page(kit, part)}</div>${number}<footer class="fictional">${FICTIONAL}</footer></section>`;
    });
}
