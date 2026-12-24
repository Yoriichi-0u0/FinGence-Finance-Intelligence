import type { SourceRow } from '../../lib/poc-anomalies/source';

/**
 * A made-up food business in Kuching, about sixty payments a month: rent, wages every week, salaries, taxes, suppliers paid for
 * each delivery, a new vendor now and then, staff claims, a bulk order before the festive season. Designed by an independent
 * reviewer to find false alarms, so its ordinary months are full of things that look odd. The limits of the checks were then set with
 * its help, so it guards against going back, and is no independent proof. Every name is invented.
 *
 * How the bank writes: INVOICES prints the invoice number, PLAIN never does, BOOKS never does and the ledger does.
 */
export type Style = 'INVOICES' | 'PLAIN' | 'BOOKS';
export type Bad = 'INVOICE_TWICE' | 'RENT_TWICE' | 'TEN_TIMES' | 'LOOK_ALIKE' | 'STRANGER' | 'SPLIT';
type Row = { date: string; who: string; cents: number; text: string; memo: string | null; bad?: Bad };
function random(seed: number) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const MONTH = ['JAN', 'FEB', 'MAC', 'APR', 'MEI', 'JUN', 'JUL', 'OGO', 'SEP', 'OKT', 'NOV', 'DIS'];
const DAILY = ['Laut Segar Seafood', 'Kampung Poultry Trading', 'Sayur Hijau Supplies'], MONTHLY = ['Kotak Packaging Supply', 'Gas Biru Dealer', 'Paku Hardware', 'Cetak Printing Works'];
const NEW = ['Angin Aircond Service', 'Papan Signboard Maker', 'Serangga Pest Control', 'Paip Plumbing Works', 'Dapur Kitchen Equipment', 'Cat Renovation', 'Api Fire Safety', 'Wayar Electrical', 'Awan IT Solutions', 'Lori Transport', 'Bersih Cleaning Services', 'Jahit Uniform Tailor', 'Pensel Stationery', 'Dewan Events Hall', 'Gambar Photo Studio', 'Tabung Masjid', 'Persatuan Jiran', 'Majlis Daerah', 'Jabatan Bomba', 'Suruhanjaya Syarikat', 'Tetuan Rakan & Co', 'Kira Audit Firm', 'Payung Takaful', 'Puspakom Cawangan', 'JPJ Cawangan'];

export function business(seed: number, style: Style, months = 24, bad: boolean = false): { rows: SourceRow[]; books: Map<string, string>; bad: Map<string, Bad> } {
    const r = random(seed), rows: Row[] = []; let invoice = 1000, voucher = 0, stranger = 0;
    const iso = (m: number, d: number) => new Date(Date.UTC(2024, m, d)).toISOString().slice(0, 10), rm = (x: number) => Math.round(x * 100);
    const pay = (date: string, who: string, amount: number, text: string, memo = text, kind?: Bad) => { rows.push({ date, who, cents: -rm(amount), text, memo: style === 'BOOKS' ? `${memo} PV-${String(++voucher).padStart(5, '0')}` : memo, bad: kind }); };
    const supplier = (date: string, who: string, amount: number, kind?: Bad, number = ++invoice) => { pay(date, who, amount, style === 'INVOICES' ? `IBG ${who.toUpperCase()} INV${number}` : `IBG TRANSFER ${who.toUpperCase()}`, style === 'BOOKS' ? `${who} INV${number}` : `${who} purchase`, kind); return number; };
    const staff = ['Tan Wei Ming', 'Nur Aisyah Binti Ahmad', 'Mohd Faizal Bin Osman', 'Lim Siew Ling', 'Dayang Norlina'], salary = [3200, 2600, 2400, 2800, 2100], hires: [number, string, number][] = [[14, 'Tan Wei Ling', 2500], [17, 'Mohd Faizul Bin Osman', 2300], [20, 'Jacqueline Anak Mawan', 2200]];
    for (let m = 0; m < months; m++) {
        const month = m % 12, tag = `${MONTH[month]} ${2024 + Math.floor(m / 12)}`, last = new Date(Date.UTC(2024, m + 1, 0)).getUTCDate(), some = (from: number, spread: number) => from + Math.floor(r() * spread);
        const rent = some(1, 4); pay(iso(m, rent), 'Padungan Properties', 4200, `SEWA KEDAI ${tag}`);
        pay(iso(m, some(8, 6)), 'Tenaga Letrik', 900 + r() * 500, 'LETRIK BILL 220045678'); pay(iso(m, some(10, 6)), 'Lembaga Air', 110 + r() * 60, 'AIR BILL 10099231'); pay(iso(m, some(12, 5)), 'Jalur Broadband', 158, 'JALUR ACC88123456');
        pay(iso(m, 15), 'KWSP', 3400 + r() * 300, `EPF ${tag}`); pay(iso(m, 15), 'PERKESO', 420 + r() * 40, `SOCSO ${tag}`); pay(iso(m, 15), 'LHDN', 600 + r() * 200, `PCB ${tag}`); pay(iso(m, 20), 'LHDN', 800, 'CP204 INSTALMENT');
        pay(iso(m, 5), 'Bank Contoh Hire Purchase', 1250, 'HP 4471220 VAN'); pay(iso(m, 28), 'Bank Contoh', 10, 'SERVICE CHARGE'); pay(iso(m, 22), 'Bank Contoh Card', 1500 + r() * 4000, 'CARD PAYMENT 4567');
        staff.forEach((s, i) => pay(iso(m, 28), s, salary[i] * (month === 0 ? 2 : 1), `SALARY ${tag}`)); for (const [from, name, amount] of hires) if (m >= from) pay(iso(m, 28), name, amount, `SALARY ${tag}`);
        for (const s of staff) if (r() < .25) pay(iso(m, some(18, 8)), s, 40 + r() * 260, 'STAFF CLAIM');
        for (let d = 1; d <= last; d++) {
            const weekday = new Date(Date.UTC(2024, m, d)).getUTCDay();
            if (weekday === 6) pay(iso(m, d), 'Part-time Crew', 650 + Math.round(r() * 6) * 25, 'WEEKLY WAGES');
            if (weekday % 2 === 1) for (const s of DAILY) if (r() < .8) supplier(iso(m, d), s, 250 + r() * 650);
            rows.push({ date: iso(m, d), who: 'POS Settlement', cents: rm(1500 + r() * 2500), text: 'POS SETTLEMENT', memo: 'Sales' });
        }
        for (const s of MONTHLY) for (const chance of [.9, .3]) if (r() < chance) supplier(iso(m, some(5, 20)), s, 300 + r() * 1500);
        for (let i = r() < .5 ? 1 : 2; i > 0; i--) { const who = `${NEW[stranger % NEW.length]}${['', ' Utara', ' Selatan'][Math.floor(stranger++ / NEW.length) % 3]}`, amount = 150 + r() * r() * 6000; if (r() < .5) supplier(iso(m, some(3, 24)), who, amount); else pay(iso(m, some(3, 24)), who, amount, 'PAYMENT'); }
        if (r() < .4) pay(iso(m, 25), 'Own Account Transfer', [2000, 5000, 10000, 20000][Math.floor(r() * 4)], 'TRANSFER TO SAVINGS');
        if (month % 2) pay(iso(m, 26), 'Kastam', 1800 + r() * 1200, 'SST-02'); if (month === 5) pay(iso(m, 14), 'Payung Insurance', 3800, 'FIRE POLICY RENEWAL'); if (month === 2 || month === 8) pay(iso(m, 9), 'Majlis Bandaraya', 640, 'CUKAI PINTU');
        if (month === 0) supplier(iso(m, 10), DAILY[0], 5200);
        if (!bad || m < 12) continue;
        // Two of each in the second year, mostly with two suppliers: what happened once to a supplier is no longer new for it. Booked like any other, but for the second invoice paid twice, which the books hold once, as is usual.
        const turn = (m - 12) % 6;
        if (turn === 0) { const amount = 1310.45 + m, n = supplier(iso(m, 6), MONTHLY[0], amount); supplier(iso(m, 6 + (m < 18 ? 5 : 16)), MONTHLY[0], amount, 'INVOICE_TWICE', n); if (m >= 18) rows.at(-1)!.memo = null; }
        if (turn === 1) pay(iso(m, rent + 3), 'Padungan Properties', 4200, `SEWA KEDAI ${tag}`, undefined, 'RENT_TWICE');
        if (turn === 2) supplier(iso(m, 11), DAILY[m < 18 ? 1 : 2], 10 * (520 + m), 'TEN_TIMES');
        if (turn === 3) supplier(iso(m, 17), m < 18 ? 'Sayur Hijau Suppiies' : 'Padungan Propertles', m < 18 ? 780 + m : 4200, 'LOOK_ALIKE');
        if (turn === 4) pay(iso(m, 19), m < 18 ? 'Bintang Jaya Resources' : 'Cahaya Global', 6400, m < 18 ? 'PAYMENT ON ACCOUNT' : 'COMMISSION', undefined, 'STRANGER');
        if (turn === 5) for (const d of [7, 8, 9]) supplier(iso(m, d), MONTHLY[m < 18 ? 2 : 3], (m < 18 ? 2950 : 1650) - d * 10, 'SPLIT');
    }
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const id = (i: number) => `B${String(i + 1).padStart(5, '0')}`, amount = (c: number) => (c / 100).toFixed(2);
    return {
        rows: rows.map((x, i): SourceRow => ({ rowId: id(i), sourceTransactionId: null, businessId: 'B', businessName: 'B', currency: 'MYR', date: x.date, period: x.date.slice(0, 7), description: x.text, direction: x.cents < 0 ? 'Debit' : 'Credit', amount: amount(Math.abs(x.cents)), signedAmount: amount(x.cents), counterparty: x.who, reference: `R${id(i)}` })),
        books: new Map(rows.flatMap((x, i) => (x.memo === null ? [] : [[id(i), x.memo] as const]))), bad: new Map(rows.flatMap((x, i) => (x.bad ? [[id(i), x.bad] as const] : []))),
    };
}
