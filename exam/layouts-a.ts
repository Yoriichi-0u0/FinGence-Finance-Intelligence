/**
 * Set A's layouts: the words, fonts and arrangement of each kind of page in set A. The rules reader is taught these labels.
 * A layout draws only what the key gives it, through the kit: no field is made up here.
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
/** A line such as "Prepared by: Finance Officer" goes to the foot of a form, where it is signed. */
const signs = (p: string) => /^[A-Z][a-z]+ by: /.test(p);

export const LAYOUTS_A: Record<string, Layout> = {
    'a-classic': {
        size: 'a4', firstPageLines: 18,
        labels: { number: 'Invoice No', date: 'Invoice Date', dueDate: 'Due Date', addressedTo: 'Bill To', subtotal: 'Subtotal', discount: 'Discount', tax: 'Service Tax {rate}%', total: 'Total (RM)', bankAccount: 'Account No' },
        typeLabels: {
            'purchase-order': { number: 'PO No', date: 'Order Date', addressedTo: 'Supplier' },
            'credit-note': { number: 'Credit Note No', date: 'Date of Issue', addressedTo: 'Credit To', total: 'Total Credit (RM)' },
        },
        titles: { 'supplier-invoice': 'INVOICE', 'purchase-order': 'PURCHASE ORDER', 'credit-note': 'CREDIT NOTE' },
        css: [
            '.a-classic{font:10.5pt/1.45 Charter,Georgia,serif}',
            '.a-classic header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #2b2b2b;padding-bottom:4mm;margin-bottom:7mm}',
            '.a-classic .issuer{font-size:16pt;font-weight:bold;max-width:115mm}',
            '.a-classic .title{font-size:19pt;color:#3a3a3a}',
            '.a-classic .meta{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8mm}',
            '.a-classic .to{max-width:80mm}.a-classic .to .k{display:block;font-weight:bold;margin-bottom:1mm}',
            '.a-classic table{border-collapse:collapse}',
            '.a-classic .facts th{text-align:left;padding:0.8mm 6mm 0.8mm 0}.a-classic .facts td{padding:0.8mm 0}',
            '.a-classic .items{width:100%;margin-bottom:5mm}',
            '.a-classic .items th{text-align:left;border-bottom:1.5px solid #2b2b2b;padding:1.5mm 0}',
            '.a-classic .items td{padding:1.6mm 0;border-bottom:1px solid #d6d6d6}',
            '.a-classic .n{text-align:right !important;white-space:nowrap;padding-left:8mm}',
            '.a-classic .sums{margin-left:auto}.a-classic .sums th{text-align:left;font-weight:normal;padding:0.8mm 12mm 0.8mm 0}.a-classic .sums td{text-align:right;white-space:nowrap}',
            '.a-classic .sums tr:last-child th,.a-classic .sums tr:last-child td{font-weight:bold;border-top:1.5px solid #2b2b2b;padding-top:1.8mm}',
            '.a-classic .account{margin-top:9mm}.a-classic .account .k{font-weight:bold;margin-right:4mm}',
            '.a-classic .notes{margin-top:7mm;color:#333}',
        ].join(''),
        page: (kit, part) => [
            part.number === 1 ? `<header><div class="issuer">${kit.field('issuer')}</div><div class="title">${kit.title}</div></header>` : `<header><div class="title">${kit.title}</div></header>`,
            `<div class="meta"><div class="to">${kit.field('addressedTo') ? `<span class="k">${kit.label('addressedTo')}</span><span class="v">${kit.field('addressedTo')}</span>` : ''}</div>`,
            `${wrap('table', 'facts', each(kit, ['number', 'date', 'dueDate'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`))}</div>`,
            items(kit, part, 'Description', 'Amount (RM)'),
            wrap('table', 'sums', each(kit, ['subtotal', 'discount', 'tax', 'total'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`)),
            each(kit, ['bankAccount'], (k, v) => `<div class="account"><span class="k">${k}</span><span class="v">${v}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    'a-band': {
        size: 'a4', firstPageLines: 20,
        labels: { number: 'Invoice #', date: 'Date', dueDate: 'Due date', addressedTo: 'Invoice to', subtotal: 'Net amount', tax: 'SST {rate}%', total: 'Amount due', bankAccount: 'Bank account' },
        typeLabels: { quotation: { number: 'Quotation #', addressedTo: 'Quotation for', total: 'Quoted total' } },
        titles: { 'supplier-invoice': 'Invoice', quotation: 'Quotation' },
        css: [
            '.a-band{font:10.5pt/1.45 Helvetica,Arial,sans-serif;padding-top:0 !important}',
            '.a-band .band{display:flex;justify-content:space-between;align-items:center;background:#1f4e5f;color:#fff;margin:0 -16mm 8mm;padding:9mm 16mm 7mm}',
            '.a-band .issuer{font-size:15pt;font-weight:bold;max-width:120mm}.a-band .title{font-size:20pt}',
            '.a-band .meta{display:flex;justify-content:space-between;margin-bottom:8mm}',
            '.a-band .to{max-width:85mm}.a-band .to .k,.a-band .facts .k{display:block;color:#1f4e5f;font-weight:bold;font-size:9pt}',
            '.a-band .facts{display:flex;gap:9mm}.a-band .facts div{min-width:22mm}',
            '.a-band table{border-collapse:collapse;width:100%}',
            '.a-band .items th{background:#e4eef1;color:#1f4e5f;text-align:left;padding:2mm 3mm}',
            '.a-band .items td{padding:1.5mm 3mm}.a-band .items tr:nth-child(odd) td{background:#f5f8f9}',
            '.a-band .n{text-align:right !important;white-space:nowrap}',
            '.a-band .sums{width:auto;margin:5mm 0 0 auto}.a-band .sums th{text-align:left;font-weight:normal;padding:1mm 12mm 1mm 3mm}.a-band .sums td{text-align:right;padding:1mm 3mm;white-space:nowrap}',
            '.a-band .sums tr:last-child th,.a-band .sums tr:last-child td{background:#1f4e5f;color:#fff;font-weight:bold;padding:2mm 3mm}',
            '.a-band .account{margin-top:8mm}.a-band .account .k{font-weight:bold;color:#1f4e5f;margin-right:4mm}',
            '.a-band .notes{margin-top:7mm;color:#333}',
        ].join(''),
        page: (kit, part) => [
            `<div class="band"><div class="issuer">${kit.field('issuer')}</div><div class="title">${kit.title}</div></div>`,
            `<div class="meta"><div class="to">${kit.field('addressedTo') ? `<span class="k">${kit.label('addressedTo')}</span><span class="v">${kit.field('addressedTo')}</span>` : ''}</div>`,
            `${wrap('div', 'facts', each(kit, ['number', 'date', 'dueDate'], (k, v) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`))}</div>`,
            items(kit, part, 'Description', 'Amount'),
            wrap('table', 'sums', each(kit, ['subtotal', 'tax', 'total'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`)),
            each(kit, ['bankAccount'], (k, v) => `<div class="account"><span class="k">${k}</span><span class="v">${v}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    'a-bilingual': {
        size: 'a4',
        labels: { number: 'No. Invois / Invoice No.', date: 'Tarikh / Date', dueDate: 'Tarikh akhir / Due date', addressedTo: 'Kepada / To', subtotal: 'Jumlah kecil / Subtotal', tax: 'Cukai / Tax', total: 'Jumlah / Total', bankAccount: 'No. akaun / Account no.' },
        typeLabels: { 'supplier-statement': { number: 'No. penyata / Statement no.', total: 'Baki / Balance' } },
        titles: { 'supplier-invoice': 'INVOIS / INVOICE', 'supplier-statement': 'PENYATA AKAUN / STATEMENT OF ACCOUNT' },
        css: [
            '.a-bilingual{font:9.5pt/1.45 Verdana,sans-serif}',
            '.a-bilingual header{text-align:center;border:1.5px solid #333;padding:5mm;margin-bottom:6mm}',
            '.a-bilingual .issuer{font-size:14pt;font-weight:bold}.a-bilingual .title{font-size:12pt;margin-top:2mm}',
            '.a-bilingual table{border-collapse:collapse;width:100%}',
            '.a-bilingual .facts{margin-bottom:6mm}.a-bilingual .facts th,.a-bilingual .facts td{border:1px solid #555;padding:1.8mm 2.5mm;text-align:left}',
            '.a-bilingual .facts th{background:#eeeeee;font-weight:normal;width:52mm}',
            '.a-bilingual .items th{border:1px solid #555;background:#eeeeee;font-weight:normal;padding:1.8mm 2.5mm;text-align:left}',
            '.a-bilingual .items td{border:1px solid #555;padding:1.8mm 2.5mm}',
            '.a-bilingual .n{text-align:right !important;white-space:nowrap;width:34mm}',
            '.a-bilingual .sums{width:auto;margin:0 0 0 auto}.a-bilingual .sums th{border:1px solid #555;border-top:0;font-weight:normal;padding:1.8mm 2.5mm;text-align:left;background:#eeeeee}',
            '.a-bilingual .sums td{border:1px solid #555;border-top:0;padding:1.8mm 2.5mm;text-align:right;width:34mm;white-space:nowrap}',
            '.a-bilingual .sums tr:last-child td,.a-bilingual .sums tr:last-child th{font-weight:bold}',
            '.a-bilingual .account{margin-top:7mm;border:1px solid #555;padding:2mm 2.5mm}.a-bilingual .account .k{margin-right:4mm}',
            '.a-bilingual .notes{margin-top:7mm}',
        ].join(''),
        page: (kit, part) => [
            `<header><div class="issuer">${kit.field('issuer')}</div><div class="title">${kit.title}</div></header>`,
            wrap('table', 'facts', each(kit, ['addressedTo', 'number', 'date', 'dueDate'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`)),
            items(kit, part, 'Perkara / Description', 'Amaun / Amount'),
            wrap('table', 'sums', each(kit, ['subtotal', 'tax', 'total'], (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`)),
            each(kit, ['bankAccount'], (k, v) => `<div class="account"><span class="k">${k}</span><span class="v">${v}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    // Each label sits above its value.
    'a-stacked': {
        size: 'a4',
        labels: { number: 'INVOICE NUMBER', date: 'ISSUED', dueDate: 'DUE', addressedTo: 'CUSTOMER', subtotal: 'SUBTOTAL', tax: 'TAX', total: 'BALANCE DUE', bankAccount: 'PAY TO' },
        titles: { 'supplier-invoice': 'INVOICE' },
        css: [
            '.a-stacked{font:10.5pt/1.45 "Avenir Next",Avenir,sans-serif}',
            '.a-stacked header{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10mm}',
            '.a-stacked .issuer{font-size:15pt;font-weight:600;max-width:120mm}.a-stacked .title{font-size:24pt;font-weight:600;color:#6b6b6b}',
            '.a-stacked .k{display:block;font-size:8.5pt;font-weight:600;color:#555;margin-bottom:0.5mm}.a-stacked .v{display:block}',
            '.a-stacked .facts{display:flex;gap:12mm;margin-bottom:7mm}',
            '.a-stacked .to{margin-bottom:9mm}',
            '.a-stacked table{border-collapse:collapse;width:100%}',
            '.a-stacked .items th{font-size:8.5pt;font-weight:600;color:#555;text-align:left;padding:0 0 2mm;border-bottom:1px solid #bbb}',
            '.a-stacked .items td{padding:2mm 0;border-bottom:1px solid #e3e3e3}',
            '.a-stacked .n{text-align:right !important;white-space:nowrap;padding-left:8mm}',
            '.a-stacked .sums{display:flex;justify-content:flex-end;gap:12mm;margin-top:7mm;text-align:right}',
            '.a-stacked .sums div:last-child .v{font-size:14pt;font-weight:600}',
            '.a-stacked .account{margin-top:10mm}',
            '.a-stacked .notes{margin-top:7mm;color:#444}',
        ].join(''),
        page: (kit, part) => [
            `<header><div class="issuer">${kit.field('issuer')}</div><div class="title">${kit.title}</div></header>`,
            wrap('div', 'facts', each(kit, ['number', 'date', 'dueDate'], (k, v) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`)),
            each(kit, ['addressedTo'], (k, v) => `<div class="to"><span class="k">${k}</span><span class="v">${v}</span></div>`),
            items(kit, part, 'DESCRIPTION', 'AMOUNT'),
            wrap('div', 'sums', each(kit, ['subtotal', 'tax', 'total'], (k, v) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`)),
            each(kit, ['bankAccount'], (k, v) => `<div class="account"><span class="k">${k}</span><span class="v">${v}</span></div>`),
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    // Receipts from a till roll, 80 mm wide.
    'a-till': {
        size: 'till',
        labels: { number: 'Receipt No', date: 'Date', subtotal: 'Subtotal', tax: 'Tax', rounding: 'Rounding', total: 'TOTAL RM' },
        titles: { receipt: 'RECEIPT' },
        css: [
            '.a-till{font:9.5pt/1.4 "Courier New",Courier,monospace}',
            '.a-till .shop{text-align:center;font-weight:bold;font-size:11pt}.a-till .title{text-align:center;margin:1mm 0 3mm}',
            '.a-till .row{display:flex;justify-content:space-between;gap:3mm}',
            '.a-till .rule{border-top:1px dashed #333;margin:2mm 0}',
            '.a-till table{border-collapse:collapse;width:100%}.a-till td{padding:0.6mm 0;vertical-align:top}',
            '.a-till .n{text-align:right;white-space:nowrap;padding-left:3mm}',
            '.a-till .total{font-weight:bold;font-size:11pt;margin-top:1mm}',
            '.a-till .notes{text-align:center;margin-top:3mm}',
        ].join(''),
        page: (kit, part) => [
            `<div class="shop">${kit.field('issuer')}</div><div class="title">${kit.title}</div>`,
            each(kit, ['number', 'date'], (k, v) => `<div class="row"><span>${k}</span><span>${v}</span></div>`),
            '<div class="rule"></div>',
            `<table>${part.lines.map(l => `<tr><td>${kit.esc(l.description)}</td><td class="n">${kit.money(l.cents)}</td></tr>`).join('')}</table>`,
            '<div class="rule"></div>',
            each(kit, ['subtotal', 'tax', 'rounding'], (k, v) => `<div class="row"><span>${k}</span><span>${v}</span></div>`),
            each(kit, ['total'], (k, v) => `<div class="row total"><span>${k}</span><span>${v}</span></div>`),
            '<div class="rule"></div>',
            wrap('div', 'notes', paragraphs(kit, part.body)),
        ].join(''),
    },

    // Prose: letters, contracts and circulars. The first paragraph is the subject.
    'a-letter': {
        size: 'a4',
        labels: { number: 'Reference', addressedTo: 'To' },
        titles: { 'grant-letter': '', contract: '', circular: 'CIRCULAR' },
        css: [
            '.a-letter{font:11pt/1.5 "Times New Roman",Times,serif}',
            '.a-letter header{text-align:center;border-bottom:1px solid #333;padding-bottom:3mm;margin-bottom:7mm}',
            '.a-letter .issuer{font-size:17pt;font-weight:bold}',
            '.a-letter .ref{display:flex;justify-content:space-between;margin-bottom:4mm}',
            '.a-letter .to{margin-bottom:7mm}',
            '.a-letter .title{text-align:center;font-size:13pt;font-weight:bold;margin-bottom:3mm}',
            '.a-letter h2{font-size:12pt;margin:0 0 4mm;text-decoration:underline}',
            '.a-letter p{margin:0 0 3mm;text-align:left}',
        ].join(''),
        page: (kit, part) => part.number > 1 ? paragraphs(kit, part.body) : [
            `<header><div class="issuer">${kit.field('issuer')}</div></header>`,
            `<div class="ref"><span>${kit.field('number') ? `${kit.label('number')}: ${kit.field('number')}` : ''}</span><span>${kit.field('date')}</span></div>`,
            each(kit, ['addressedTo'], (k, v) => `<div class="to"><span>${k}:</span> <span>${v}</span></div>`),
            kit.title ? `<div class="title">${kit.title}</div>` : '',
            part.body.length ? `<h2>${kit.esc(part.body[0])}</h2>${paragraphs(kit, part.body.slice(1))}` : '',
        ].join(''),
    },

    // Tables a company draws up for itself: budgets, claims and payroll.
    'a-form': {
        size: 'a4',
        labels: { number: 'Reference No', date: 'Date', total: 'Total' },
        titles: { budget: 'Budget', 'staff-claim': 'Staff Expense Claim', 'payroll-summary': 'Payroll Summary' },
        css: [
            '.a-form{font:10pt/1.45 Arial,Helvetica,sans-serif}',
            '.a-form header{border-bottom:3px solid #444;padding-bottom:3mm;margin-bottom:6mm}',
            '.a-form .issuer{font-size:11pt;color:#444}.a-form .title{font-size:18pt;font-weight:bold;margin-top:1mm}',
            '.a-form table{border-collapse:collapse;width:100%}',
            '.a-form .facts{width:auto;margin-bottom:6mm}.a-form .facts th,.a-form .facts td{border:1px solid #777;padding:1.5mm 3mm;text-align:left}.a-form .facts th{background:#f0f0f0}',
            '.a-form .notes{margin-bottom:5mm}',
            '.a-form .items th{border:1px solid #777;background:#f0f0f0;padding:1.8mm 3mm;text-align:left}',
            '.a-form .items td{border:1px solid #777;padding:1.6mm 3mm}',
            '.a-form .n{text-align:right !important;white-space:nowrap;width:40mm}',
            '.a-form .items tr.sum th,.a-form .items tr.sum td{font-weight:bold;background:#f0f0f0;border-top:2px solid #444}',
            '.a-form .signs{display:flex;gap:10mm;margin-top:14mm}.a-form .signs p{flex:1;border-top:1px solid #444;padding-top:2mm}',
        ].join(''),
        page: (kit, part) => [
            `<header><div class="issuer">${kit.field('issuer')}</div><div class="title">${kit.title}</div></header>`,
            wrap('table', 'facts', `<tr>${each(kit, ['number', 'date'], (k, v) => `<th>${k}</th><td>${v}</td>`)}</tr>`.replace('<tr></tr>', '')),
            wrap('div', 'notes', paragraphs(kit, part.body.filter(p => !signs(p)))),
            `<table class="items"><tr><th>Item</th><th class="n">Amount</th></tr>`,
            part.lines.map(l => `<tr><td>${kit.esc(l.description)}</td><td class="n">${kit.money(l.cents)}</td></tr>`).join(''),
            each(kit, ['total'], (k, v) => `<tr class="sum"><th>${k}</th><td class="n">${v}</td></tr>`),
            '</table>',
            wrap('div', 'signs', paragraphs(kit, part.body.filter(signs))),
        ].join(''),
    },
};
