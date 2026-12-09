/**
 * Set B's layouts: the words, fonts and arrangement of each kind of page in set B. Set B is held back for the end of each
 * milestone, so its labels are its own and are never taught to a reader. A layout draws only what the key gives it.
 */
import type { Kit, Layout, Part } from './draw';
import type { FieldName } from '../lib/papers/contract';

/** One row for each field the key prints on this page, in the order given. */
const each = (kit: Kit, names: FieldName[], row: (label: string, value: string) => string) => names.map(name => kit.field(name) ? row(kit.label(name), kit.field(name)) : '').join('');
const paragraphs = (kit: Kit, body: string[]) => body.map(p => `<p>${kit.esc(p)}</p>`).join('');
const wrap = (tag: string, cls: string, inner: string) => inner ? `<${tag} class="${cls}">${inner}</${tag}>` : '';
const items = (kit: Kit, part: Part, what: string, amount: string) => part.lines.length
    ? `<table class="items"><tr><th>${what}</th><th class="n">${amount}</th></tr>${part.lines.map(l => `<tr><td>${kit.esc(l.description)}</td><td class="n">${kit.money(l.cents)}</td></tr>`).join('')}</table>`
    : '';
/** A line such as "Prepared by: Project Leader" goes to the foot of a form, where it is signed. */
const signs = (p: string) => /^[A-Z][a-z]+ by: /.test(p);
/** A short first paragraph with no sentence in it, such as a firm's trade, is printed under its name. */
const motto = (body: string[]) => body.length > 1 && !/[.:]/.test(body[0]) ? body[0] : null;

export const LAYOUTS_B: Record<string, Layout> = {
    'b-ledger': {
        size: 'a4',
        labels: { number: 'Document No.', date: 'Dated', dueDate: 'Settle by', addressedTo: 'For the account of', subtotal: 'Sum of items', tax: 'Tax at {rate}%', total: 'Grand total', bankAccount: 'Remit to' },
        titles: { 'supplier-invoice': 'TAX INVOICE', 'sales-invoice': 'TAX INVOICE' },
        untaxedTitles: { 'supplier-invoice': 'INVOICE', 'sales-invoice': 'INVOICE' },
        css: [
            '.b-ledger{font:10.5pt/1.5 Palatino,"Palatino Linotype",serif}',
            '.b-ledger .issuer{font-size:17pt;border-bottom:3px double #333;padding-bottom:2mm}',
            '.b-ledger .title{text-align:center;font-size:13pt;font-weight:bold;margin:5mm 0 6mm}',
            '.b-ledger .meta{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:7mm}',
            '.b-ledger .to{max-width:85mm}.b-ledger .to .k{display:block;font-style:italic}',
            '.b-ledger table{border-collapse:collapse}',
            '.b-ledger .facts td,.b-ledger .facts th{padding:0.8mm 0;text-align:left}.b-ledger .facts th{font-weight:normal;font-style:italic;padding-right:7mm}',
            '.b-ledger .items{width:100%}.b-ledger .items th{font-weight:normal;font-style:italic;text-align:left;border-top:1px solid #333;border-bottom:1px solid #333;padding:1.5mm 0}',
            '.b-ledger .items td{padding:1.8mm 0;border-bottom:1px solid #aaa}',
            '.b-ledger .n{text-align:right !important;white-space:nowrap;padding-left:8mm}',
            '.b-ledger .sums{margin:4mm 0 0 auto}.b-ledger .sums th{font-weight:normal;text-align:left;padding:1mm 14mm 1mm 0}.b-ledger .sums td{text-align:right;white-space:nowrap}',
            '.b-ledger .sums tr:last-child th,.b-ledger .sums tr:last-child td{font-weight:bold;border-top:3px double #333;padding-top:2mm}',
            '.b-ledger .account{margin-top:9mm}.b-ledger .account .k{font-style:italic;margin-right:4mm}',
            '.b-ledger .notes{margin-top:7mm;font-style:italic}',
        ].join(''),
        page: (kit, part) => [
            `<div class="issuer">${kit.field('issuer')}</div><div class="title">${kit.title}</div>`,
            `<div class="meta"><div class="to">${kit.field('addressedTo') ? `<span class="k">${kit.label('addressedTo')}</span><span class="v">${kit.field('addressedTo')}</span>` : ''}</div>`,
            `${wrap('table', 'facts', each(kit, ['number', 'date', 'dueDate'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`))}</div>`,
            items(kit, part, 'Particulars', 'Amount'),
            wrap('table', 'sums', each(kit, ['subtotal', 'tax', 'total'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`)),
            each(kit, ['bankAccount'], (k, v) => `<div class="account"><span class="k">${k}</span><span class="v">${v}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    // Everything on the centre line.
    'b-centred': {
        size: 'a4',
        labels: { number: 'Our ref', date: 'Issued on', dueDate: 'Pay by', addressedTo: 'Charge to', subtotal: 'Before tax', tax: 'Tax on services', total: 'Payable', bankAccount: 'Credit to account' },
        typeLabels: {
            'purchase-order': { number: 'Order ref', date: 'Ordered on', addressedTo: 'Vendor', total: 'Order value' },
            'credit-note': { number: 'Memo ref', addressedTo: 'Credited to', total: 'Credit value' },
        },
        titles: { 'supplier-invoice': 'INVOICE', 'purchase-order': 'LOCAL PURCHASE ORDER', 'credit-note': 'CREDIT MEMO' },
        css: [
            // Futura draws its 1 with a flag, so a date or an amount never reads as a letter I.
            '.b-centred{font:10.5pt/1.45 Futura,"Century Gothic",sans-serif;text-align:center}',
            '.b-centred .issuer{font-size:19pt;margin-top:2mm}.b-centred .motto{color:#555;margin-top:1mm}',
            '.b-centred .title{display:inline-block;border:1.5px solid #222;padding:1.5mm 8mm;margin:6mm 0 5mm;font-size:12pt}',
            '.b-centred .line{margin:0.8mm 0}.b-centred .k{color:#555;margin-right:3mm}',
            '.b-centred .to{margin:5mm 0 7mm}.b-centred .to .k{display:block;margin:0}',
            '.b-centred table{border-collapse:collapse;margin:0 auto}',
            '.b-centred .items{width:150mm}.b-centred .items th{border-bottom:1px solid #222;padding:1.5mm 3mm;font-weight:normal;color:#555;text-align:left}',
            '.b-centred .items td{padding:1.6mm 3mm;text-align:left;border-bottom:1px solid #e0e0e0}',
            '.b-centred .n{text-align:right !important;white-space:nowrap}',
            '.b-centred .sums{margin-top:5mm}.b-centred .sums th{font-weight:normal;color:#555;padding:1mm 8mm 1mm 0;text-align:right}.b-centred .sums td{text-align:left;padding:1mm 0;white-space:nowrap}',
            '.b-centred .sums tr:last-child th,.b-centred .sums tr:last-child td{font-size:13pt;color:#111;padding-top:2.5mm}',
            '.b-centred .account{margin-top:8mm}',
            '.b-centred .notes{margin-top:6mm;color:#333}',
        ].join(''),
        page: (kit, part) => {
            const tagline = part.number === 1 ? motto(part.body) : null, body = tagline ? part.body.slice(1) : part.body;
            return [
                `<div class="issuer">${kit.field('issuer')}</div>`, tagline ? `<div class="motto">${kit.esc(tagline)}</div>` : '',
                `<div class="title">${kit.title}</div>`,
                each(kit, ['number', 'date', 'dueDate'], (k, v) => `<div class="line"><span class="k">${k}</span><span class="v">${v}</span></div>`),
                each(kit, ['addressedTo'], (k, v) => `<div class="to"><span class="k">${k}</span><span class="v">${v}</span></div>`),
                items(kit, part, 'Item', 'RM'),
                wrap('table', 'sums', each(kit, ['subtotal', 'tax', 'total'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`)),
                each(kit, ['bankAccount'], (k, v) => `<div class="account"><span class="k">${k}</span><span class="v">${v}</span></div>`),
                wrap('div', 'notes', paragraphs(kit, body)),
            ].join('');
        },
    },

    'b-malay': {
        size: 'a4',
        labels: { number: 'No. Bil', date: 'Tarikh bil', dueDate: 'Bayar sebelum', addressedTo: 'Dikeluarkan kepada', subtotal: 'Jumlah sebelum cukai', discount: 'Diskaun', tax: 'Cukai perkhidmatan', total: 'Jumlah perlu dibayar', bankAccount: 'Akaun bank' },
        titles: { 'supplier-invoice': 'BIL' },
        css: [
            '.b-malay{font:10.5pt/1.45 "Trebuchet MS",sans-serif}',
            '.b-malay header{display:flex;justify-content:space-between;align-items:center;border-left:5mm solid #7a3b2e;padding:2mm 0 2mm 5mm;margin-bottom:8mm}',
            '.b-malay .issuer{font-size:16pt;font-weight:bold;max-width:125mm}',
            '.b-malay .title{background:#7a3b2e;color:#fff;font-size:16pt;font-weight:bold;padding:2mm 7mm}',
            '.b-malay .facts{display:grid;grid-template-columns:1fr 1fr;gap:3mm 10mm;margin-bottom:8mm}',
            '.b-malay .k{display:block;color:#5e2a20;font-size:10pt;font-weight:bold}',
            '.b-malay table{border-collapse:collapse;width:100%}',
            '.b-malay .items th{text-align:left;border-bottom:2px solid #7a3b2e;padding:1.5mm 2mm;color:#7a3b2e}',
            '.b-malay .items td{padding:1.8mm 2mm;border-bottom:1px solid #e6d9d6}',
            '.b-malay .n{text-align:right !important;white-space:nowrap}',
            '.b-malay .sums{width:auto;margin:5mm 0 0 auto}.b-malay .sums th{text-align:left;font-weight:normal;padding:1mm 12mm 1mm 2mm}.b-malay .sums td{text-align:right;padding:1mm 2mm;white-space:nowrap}',
            '.b-malay .sums tr:last-child th,.b-malay .sums tr:last-child td{font-weight:bold;border-top:2px solid #7a3b2e;padding-top:2mm}',
            '.b-malay .account{margin-top:8mm;padding:2.5mm 4mm;background:#f6efed}.b-malay .account .k{display:inline;margin-right:4mm}',
            '.b-malay .notes{margin-top:7mm}',
        ].join(''),
        page: (kit, part) => [
            `<header><div class="issuer">${kit.field('issuer')}</div><div class="title">${kit.title}</div></header>`,
            wrap('div', 'facts', each(kit, ['number', 'date', 'addressedTo', 'dueDate'], (k, v) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`)),
            items(kit, part, 'Butiran', 'Amaun'),
            wrap('table', 'sums', each(kit, ['subtotal', 'discount', 'tax', 'total'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`)),
            each(kit, ['bankAccount'], (k, v) => `<div class="account"><span class="k">${k}</span><span class="v">${v}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    // Every amount and value on the left, its label on the right.
    'b-side': {
        size: 'a4', firstPageLines: 16,
        labels: { number: 'Bill ref', date: 'Bill date', dueDate: 'Pay before', addressedTo: 'Billed party', subtotal: 'Goods and services', tax: 'Government tax', total: 'Please pay', bankAccount: 'Into account' },
        typeLabels: { quotation: { number: 'Quote ref', date: 'Quote date', addressedTo: 'Quoted to', total: 'Quoted price' } },
        titles: { 'supplier-invoice': 'Bill', quotation: 'Quote' },
        css: [
            '.b-side{font:10.5pt/1.45 Rockwell,"Courier New",serif}',
            '.b-side header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:9mm}',
            '.b-side .title{font-size:26pt;color:#2d5a27}.b-side .issuer{font-size:13pt;text-align:right;max-width:110mm;padding-top:3mm}',
            '.b-side .row{display:flex;gap:6mm;padding:0.9mm 0}',
            '.b-side .row .v{width:75mm}.b-side .row .k{color:#2d5a27}',
            '.b-side .facts{margin-bottom:8mm;border-top:1px solid #2d5a27;border-bottom:1px solid #2d5a27;padding:2mm 0}',
            '.b-side table{border-collapse:collapse;width:100%}',
            '.b-side .items th{text-align:left;color:#2d5a27;font-weight:normal;border-bottom:1px solid #2d5a27;padding:1.5mm 0}',
            '.b-side .items td{padding:1.4mm 0;border-bottom:1px solid #e2e8e1}',
            '.b-side .items .n{box-sizing:border-box;width:44mm;white-space:nowrap;text-align:right !important;padding-right:8mm}',
            '.b-side .sums{margin-top:6mm}.b-side .sums .row:last-child{font-size:13pt;font-weight:bold;border-top:1.5px solid #2d5a27;padding-top:2mm;margin-top:1mm}',
            '.b-side .sums .row .v{box-sizing:border-box;width:44mm;flex:none;white-space:nowrap;text-align:right;padding-right:8mm}',
            '.b-side .account{margin-top:7mm}',
            '.b-side .notes{margin-top:7mm}',
        ].join(''),
        page: (kit, part) => [
            `<header><div class="title">${kit.title}</div><div class="issuer">${kit.field('issuer')}</div></header>`,
            wrap('div', 'facts', each(kit, ['number', 'date', 'dueDate', 'addressedTo'], (k, v) => `<div class="row"><span class="v">${v}</span><span class="k">${k}</span></div>`)),
            part.lines.length ? `<table class="items"><tr><th class="n">Amount</th><th>For</th></tr>${part.lines.map(l => `<tr><td class="n">${kit.money(l.cents)}</td><td>${kit.esc(l.description)}</td></tr>`).join('')}</table>` : '',
            wrap('div', 'sums', each(kit, ['subtotal', 'tax', 'total'], (k, v) => `<div class="row"><span class="v">${v}</span><span class="k">${k}</span></div>`)),
            each(kit, ['bankAccount'], (k, v) => `<div class="account row"><span class="v">${v}</span><span class="k">${k}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    // Receipts from a till roll, in Malay.
    'b-till': {
        size: 'till',
        labels: { number: 'Bil No', date: 'Tarikh beli', subtotal: 'Harga barang', tax: 'Cukai perkhidmatan {rate}%', rounding: 'Pembundaran', total: 'PERLU BAYAR' },
        titles: { receipt: 'RESIT' },
        css: [
            '.b-till{font:9pt/1.45 "Andale Mono",monospace}',
            '.b-till .shop{text-align:center;font-size:11pt;margin-bottom:1mm}.b-till .title{text-align:center;font-weight:bold;margin-bottom:3mm}',
            '.b-till .row{display:flex;justify-content:space-between;gap:3mm}',
            '.b-till .rule{border-top:1.5px solid #222;margin:2mm 0}',
            '.b-till table{border-collapse:collapse;width:100%}.b-till td{padding:0.8mm 0;vertical-align:top}',
            '.b-till .n{text-align:right;white-space:nowrap;padding-left:3mm}',
            '.b-till .total{font-size:11pt;margin-top:1.5mm;border-top:1px dashed #222;padding-top:1.5mm}',
            '.b-till .notes{text-align:center;margin-top:3mm}',
        ].join(''),
        page: (kit, part) => [
            `<div class="shop">${kit.field('issuer')}</div><div class="title">${kit.title}</div>`,
            each(kit, ['date', 'number'], (k, v) => `<div class="row"><span>${k}</span><span>${v}</span></div>`),
            '<div class="rule"></div>',
            `<table>${part.lines.map(l => `<tr><td>${kit.esc(l.description)}</td><td class="n">${kit.money(l.cents)}</td></tr>`).join('')}</table>`,
            '<div class="rule"></div>',
            each(kit, ['subtotal', 'tax', 'rounding'], (k, v) => `<div class="row"><span>${k}</span><span>${v}</span></div>`),
            each(kit, ['total'], (k, v) => `<div class="row total"><span>${k}</span><span>${v}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    // Prose: letters, contracts, policies and procedures. The first paragraph is the subject.
    'b-letter': {
        size: 'a4',
        labels: { number: 'Ref. no.', addressedTo: 'Attention' },
        titles: { 'grant-letter': '', contract: '', policy: '', procedure: '' },
        css: [
            '.b-letter{font:11pt/1.5 Baskerville,"Baskerville Old Face",serif}',
            '.b-letter header{border-bottom:0.5px solid #555;padding-bottom:2mm;margin-bottom:6mm;font-size:16pt}',
            '.b-letter .date{text-align:right;margin-bottom:3mm}',
            '.b-letter .line{margin-bottom:1mm}.b-letter .k{font-style:italic;margin-right:2mm}',
            '.b-letter h2{font-size:12.5pt;font-weight:bold;margin:6mm 0 4mm}',
            '.b-letter p{margin:0 0 3mm}',
        ].join(''),
        page: (kit, part) => part.number > 1 ? paragraphs(kit, part.body) : [
            `<header>${kit.field('issuer')}</header>`,
            `<div class="date">${kit.field('date')}</div>`,
            each(kit, ['number', 'addressedTo'], (k, v) => `<div class="line"><span class="k">${k}:</span><span>${v}</span></div>`),
            part.body.length ? `<h2>${kit.esc(part.body[0])}</h2>${paragraphs(kit, part.body.slice(1))}` : '',
        ].join(''),
    },

    // Tables the company draws up for itself: plans and statements.
    'b-form': {
        size: 'a4',
        labels: { number: 'Doc. ref', date: 'Prepared on', total: 'Overall' },
        titles: { 'project-plan': 'Project Plan', 'financial-statement': 'Statement of Financial Position' },
        css: [
            '.b-form{font:10pt/1.45 Tahoma,Verdana,sans-serif}',
            '.b-form header{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:4mm}',
            '.b-form .title{font-size:17pt;font-weight:bold;color:#24476b;max-width:110mm}.b-form .issuer{font-size:9.5pt;text-align:right;max-width:60mm}',
            '.b-form .facts{display:flex;gap:12mm;background:#e9eef4;padding:2.5mm 4mm;margin-bottom:6mm}.b-form .k{color:#24476b;margin-right:3mm}',
            '.b-form .notes{margin-bottom:5mm}',
            '.b-form table{border-collapse:collapse;width:100%}',
            '.b-form .items th{background:#24476b;color:#fff;font-weight:normal;padding:2mm 3mm;text-align:left}',
            '.b-form .items td{padding:1.6mm 3mm;border-bottom:1px solid #cdd6e0}.b-form .items tr:nth-child(even) td{background:#f4f7fa}',
            '.b-form .n{text-align:right !important;white-space:nowrap;width:42mm}',
            '.b-form .items tr.sum th,.b-form .items tr.sum td{font-weight:bold;color:#111;border-top:2px solid #24476b;padding:2mm 3mm;text-align:left;background:#fff}',
            '.b-form .signs{margin-top:12mm}.b-form .signs p{border-bottom:1px dotted #555;padding-bottom:5mm;width:90mm}',
        ].join(''),
        page: (kit, part) => [
            `<header><div class="title">${kit.title}</div><div class="issuer">${kit.field('issuer')}</div></header>`,
            wrap('div', 'facts', each(kit, ['number', 'date'], (k, v) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`)),
            wrap('div', 'notes', paragraphs(kit, part.body.filter(p => !signs(p)))),
            `<table class="items"><tr><th>Item</th><th class="n">RM</th></tr>`,
            part.lines.map(l => `<tr><td>${kit.esc(l.description)}</td><td class="n">${kit.money(l.cents)}</td></tr>`).join(''),
            each(kit, ['total'], (k, v) => `<tr class="sum"><th>${k}</th><td class="n">${v}</td></tr>`),
            '</table>',
            wrap('div', 'signs', paragraphs(kit, part.body.filter(signs))),
        ].join(''),
    },
};
