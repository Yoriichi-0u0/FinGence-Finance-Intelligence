/**
 * Made-up Malaysian small and medium companies, two years of spending each. Written by somebody who had not seen the rule in
 * lib/anomalies/spending.ts, as a blind test of it (30 December 2026). Every label comes from what was planned for the company, never from the
 * resulting amounts. The rule was then set with its help, so it guards against going back, and is no independent proof any more.
 */

export type Company = {
  id: string;
  months: string[];
  rows: { month: string; day: number; payee: string; category: string; cents: number }[];
  rises: { category: string; from: string; factor: number }[];
  odd: { category: string; kind: string }[];
};

const N = 24;
const LAST3 = N - 3;

// ---------- chance ----------

type Rng = {
  u: () => number;
  range: (a: number, b: number) => number;
  int: (a: number, b: number) => number;
  pick: <T>(list: readonly T[]) => T;
  chance: (p: number) => boolean;
  norm: () => number;
  poisson: (mean: number) => number;
};

function makeRng(seed: string): Rng {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let a = h >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 5; i++) u();
  const norm = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return {
    u,
    norm,
    range: (x, y) => x + (y - x) * u(),
    int: (x, y) => x + Math.floor(u() * (y - x + 1)),
    pick: (list) => list[Math.floor(u() * list.length)],
    chance: (p) => u() < p,
    poisson: (mean) => {
      const limit = Math.exp(-mean);
      let k = 0;
      let p = u();
      while (p > limit) {
        k++;
        p *= u();
      }
      return k;
    },
  };
}

// ---------- calendar and seasons ----------

const DAY = 86400000;
const RAYA: Record<number, number> = {
  2023: Date.UTC(2023, 3, 22), 2024: Date.UTC(2024, 3, 10), 2025: Date.UTC(2025, 2, 31),
  2026: Date.UTC(2026, 2, 20), 2027: Date.UTC(2027, 2, 10),
};
const CNY: Record<number, number> = {
  2023: Date.UTC(2023, 0, 22), 2024: Date.UTC(2024, 1, 10), 2025: Date.UTC(2025, 0, 29),
  2026: Date.UTC(2026, 1, 17), 2027: Date.UTC(2027, 1, 6),
};

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** Share of the run-up to a festival that falls inside the month. */
function runUp(feast: number, length: number, y: number, m: number): number {
  const start = Date.UTC(y, m, 1);
  const end = start + daysIn(y, m) * DAY;
  return Math.max(0, Math.min(end, feast) - Math.max(start, feast - length * DAY)) / (length * DAY);
}

const BY_MONTH: Record<string, number[]> = {
  //         J    F    M    A    M    J    J    A    S    O    N    D
  flat:     [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  hot:      [-0.08, -0.03, 0.08, 0.14, 0.16, 0.1, 0.04, 0.02, 0, -0.02, -0.07, -0.1],
  school:   [-0.25, 0.02, 0.05, 0.05, 0, -0.05, 0.08, 0.18, 0.3, 0.35, 0.05, -0.5],
  holiday:  [-0.12, -0.08, -0.15, -0.15, 0.1, 0.35, 0, 0.18, 0.05, -0.12, 0.2, 0.6],
  rain:     [0.6, 0.25, -0.1, -0.2, -0.25, -0.25, -0.25, -0.2, -0.05, 0.1, 0.4, 0.75],
  yearend:  [-0.25, -0.2, -0.08, -0.08, -0.1, -0.05, -0.02, 0, 0.1, 0.35, 0.6, 0.45],
  harvest:  [-0.28, -0.32, -0.18, -0.05, 0.02, 0.05, 0.15, 0.28, 0.32, 0.25, 0, -0.18],
  building: [-0.18, -0.25, 0.05, 0.1, 0.12, 0.12, 0.12, 0.1, 0.08, 0.02, -0.08, -0.15],
  festive:  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.04, 0.22],
  monsoonSea: [-0.35, -0.2, 0.05, 0.15, 0.2, 0.18, 0.12, 0.1, 0.05, 0, -0.2, -0.38],
};

type Festive = { raya: number; cny: number };
function season(key: string, y: number, m: number, f: Festive): number {
  let s = BY_MONTH[key][m];
  if (key === 'festive') s += f.raya * runUp(RAYA[y], 28, y, m) + f.cny * runUp(CNY[y], 20, y, m);
  return s;
}

// ---------- kinds of spending ----------

type Kind = 'bill' | 'fixed' | 'payroll' | 'statutory' | 'orders' | 'sporadic' | 'yearly' | 'retainer' | 'quarterly';

type Lib = {
  name: string;
  kind: Kind;
  n: number; // accounts, or orders in a month
  sigma: number;
  grow: number; // how far it follows the size of the business
  own?: string; // a season of its own
  link: number; // how far it follows the season of the trade
  payees: string[];
  rise?: { how: ('price' | 'volume' | 'extra' | 'switch' | 'leak')[]; lo: number; hi: number };
};

const LIB: Record<string, Lib> = {
  electricity: { name: 'Electricity', kind: 'bill', n: 1, sigma: 0.05, grow: 0.35, own: 'hot', link: 0.35, payees: ['Tenaga Wilayah Bhd'], rise: { how: ['price'], lo: 1.4, hi: 2.2 } },
  water: { name: 'Water', kind: 'bill', n: 1, sigma: 0.1, grow: 0.3, link: 0.4, payees: ['Lembaga Air Negeri'], rise: { how: ['leak', 'leak', 'price'], lo: 1.5, hi: 3 } },
  internet: { name: 'Internet and phone', kind: 'bill', n: 2, sigma: 0.03, grow: 0.1, link: 0, payees: ['Jalur Lebar Net', 'Selular Kita'], rise: { how: ['extra', 'price'], lo: 1.4, hi: 2 } },
  rent: { name: 'Rent', kind: 'fixed', n: 1, sigma: 0, grow: 0, link: 0, payees: ['*Properties'], rise: { how: ['extra'], lo: 1.4, hi: 2 } },
  wages: { name: 'Wages', kind: 'payroll', n: 1, sigma: 0.02, grow: 0.7, link: 0.12, payees: ['Staff salaries'], rise: { how: ['volume'], lo: 1.4, hi: 1.8 } },
  statutory: { name: 'EPF, SOCSO and tax', kind: 'statutory', n: 1, sigma: 0, grow: 0, link: 0, payees: ['KWSP', 'PERKESO', 'LHDN PCB'] },
  stock: { name: 'Stock', kind: 'orders', n: 14, sigma: 0.45, grow: 1, link: 1, payees: ['*Supplies', '*Trading', '*Marketing', '*Distribution'], rise: { how: ['price', 'switch'], lo: 1.4, hi: 1.75 } },
  packaging: { name: 'Packaging', kind: 'orders', n: 5, sigma: 0.35, grow: 0.9, link: 0.8, payees: ['*Packaging', '*Plastics'], rise: { how: ['price', 'switch', 'volume'], lo: 1.4, hi: 2 } },
  fuel: { name: 'Fuel', kind: 'orders', n: 18, sigma: 0.3, grow: 0.7, link: 0.6, payees: ['Stesen Minyak Jaya', 'Fleet card', 'Stesen Minyak Simpang Tiga'], rise: { how: ['volume', 'price'], lo: 1.4, hi: 2 } },
  courier: { name: 'Courier and delivery', kind: 'orders', n: 9, sigma: 0.4, grow: 1, link: 0.9, payees: ['Laju Ekspres', 'Hantar Kilat', '*Logistics'], rise: { how: ['volume', 'price'], lo: 1.5, hi: 3 } },
  repairs: { name: 'Repairs and maintenance', kind: 'sporadic', n: 1.3, sigma: 0.95, grow: 0.2, link: 0, payees: ['*Engineering', '*Air-Cond Service', '*Renovation', 'Ah Seng Plumbing'] },
  vehicles: { name: 'Vehicle upkeep', kind: 'sporadic', n: 2.2, sigma: 0.75, grow: 0.4, link: 0.2, payees: ['*Auto Service', '*Tyre Centre'] },
  insurance: { name: 'Insurance', kind: 'yearly', n: 1, sigma: 0.04, grow: 0, link: 0, payees: ['Perlindungan Am Takaful', '*Insurance Agency'] },
  licences: { name: 'Licences and permits', kind: 'yearly', n: 2, sigma: 0.05, grow: 0, link: 0, payees: ['Majlis Perbandaran', 'Jabatan Bomba', 'SSM'] },
  accounting: { name: 'Accounting and audit', kind: 'retainer', n: 1, sigma: 0, grow: 0, link: 0, payees: ['*& Associates'] },
  software: { name: 'Software subscriptions', kind: 'fixed', n: 2, sigma: 0, grow: 0, link: 0, payees: ['Kira Cloud', 'Awan POS', 'Pejabat365'], rise: { how: ['price', 'extra'], lo: 1.4, hi: 2.6 } },
  ads: { name: 'Advertising', kind: 'orders', n: 5, sigma: 0.4, grow: 0.5, link: 1.3, payees: ['Social media ads', 'Search ads', '*Media', '*Signage'], rise: { how: ['volume'], lo: 1.5, hi: 3 } },
  cleaning: { name: 'Cleaning', kind: 'fixed', n: 1, sigma: 0, grow: 0, link: 0, payees: ['*Cleaning Services'], rise: { how: ['switch', 'extra'], lo: 1.4, hi: 2.1 } },
  security: { name: 'Security guards', kind: 'fixed', n: 1, sigma: 0, grow: 0, link: 0, payees: ['*Security'], rise: { how: ['extra', 'switch'], lo: 1.4, hi: 2 } },
  waste: { name: 'Waste disposal', kind: 'bill', n: 1, sigma: 0.09, grow: 0.5, link: 0.5, payees: ['*Waste Management'], rise: { how: ['price', 'switch'], lo: 1.4, hi: 2.2 } },
  office: { name: 'Office supplies', kind: 'orders', n: 4, sigma: 0.65, grow: 0.3, link: 0.2, payees: ['*Stationery', 'Kedai Buku Ilmu', 'Online marketplace'] },
  travel: { name: 'Travel', kind: 'sporadic', n: 2.4, sigma: 0.7, grow: 0.3, link: 0, payees: ['Airline tickets', '*Travel', 'Staff mileage claims', 'Hotel bookings'] },
  gas: { name: 'Cooking gas', kind: 'orders', n: 6, sigma: 0.15, grow: 0.8, link: 0.9, payees: ['*Gas Supply'], rise: { how: ['price', 'switch'], lo: 1.4, hi: 1.8 } },
  subcon: { name: 'Subcontractors', kind: 'orders', n: 5, sigma: 0.6, grow: 1, link: 1, payees: ['*Construction', '*Works', '*Electrical', 'Tan Wiring'] },
  hire: { name: 'Equipment hire', kind: 'orders', n: 3, sigma: 0.45, grow: 0.8, link: 1, payees: ['*Machinery', '*Scaffolding'] },
  cards: { name: 'Card and bank charges', kind: 'bill', n: 2, sigma: 0.06, grow: 1, link: 0.9, payees: ['Bank charges', 'Card terminal fees'], rise: { how: ['price'], lo: 1.4, hi: 1.9 } },
  meals: { name: 'Staff meals', kind: 'orders', n: 12, sigma: 0.35, grow: 0.5, link: 0.3, payees: ['Kedai Makan Mak Som', '*Catering', 'Kopitiam Tong Fatt'], rise: { how: ['volume'], lo: 1.4, hi: 2 } },
  laundry: { name: 'Laundry and linen', kind: 'orders', n: 8, sigma: 0.2, grow: 0.9, link: 1, payees: ['*Laundry'], rise: { how: ['price', 'switch'], lo: 1.4, hi: 1.9 } },
  training: { name: 'Training', kind: 'sporadic', n: 0.35, sigma: 0.6, grow: 0, link: 0, payees: ['*Training', 'HRD Corp levy course'] },
  pest: { name: 'Pest control', kind: 'quarterly', n: 1, sigma: 0, grow: 0, link: 0, payees: ['*Pest Control'] },
  leasing: { name: 'Equipment leasing', kind: 'fixed', n: 1, sigma: 0, grow: 0, link: 0, payees: ['*Leasing'], rise: { how: ['extra'], lo: 1.4, hi: 2.2 } },
};

type Cat = [key: string, base: number, name?: string, seasonOverride?: string];
type Trade = { season: string; amp: number; staff: [number, number]; pay: number; weekly?: boolean; must: Cat[]; may: Cat[] };

// Ringgit in an ordinary month for a middling company of the trade.
const TRADES: Trade[] = [
  { season: 'festive', amp: 0.5, staff: [6, 22], pay: 2100,
    must: [['stock', 38000, 'Food and drinks'], ['gas', 1900], ['electricity', 4200], ['water', 620], ['rent', 7500], ['wages', 0], ['repairs', 900]],
    may: [['statutory', 0], ['packaging', 1700], ['cards', 1300], ['pest', 420], ['cleaning', 900], ['licences', 700], ['ads', 900], ['waste', 380], ['internet', 330], ['meals', 700]] },
  { season: 'festive', amp: 1, staff: [5, 16], pay: 2000,
    must: [['stock', 26000, 'Flour, sugar and butter'], ['packaging', 4200], ['electricity', 5200], ['rent', 5200], ['wages', 0], ['fuel', 1100]],
    may: [['statutory', 0], ['gas', 1500], ['water', 420], ['ads', 1100], ['repairs', 800], ['courier', 1600], ['insurance', 3200], ['internet', 260], ['software', 380], ['pest', 380]] },
  { season: 'holiday', amp: 1, staff: [10, 40], pay: 2200,
    must: [['laundry', 5200], ['electricity', 14500], ['water', 2600], ['wages', 0], ['stock', 9500, 'Guest supplies and breakfast'], ['repairs', 3800], ['cards', 4200, 'Booking site commission']],
    may: [['statutory', 0], ['security', 5600], ['ads', 2800], ['licences', 3800], ['internet', 1100], ['insurance', 14000], ['pest', 900], ['waste', 750], ['software', 1200], ['rent', 21000]] },
  { season: 'building', amp: 1, staff: [8, 45], pay: 2300, weekly: true,
    must: [['stock', 62000, 'Building materials'], ['subcon', 48000], ['hire', 9500], ['fuel', 4300, 'Diesel'], ['wages', 0], ['vehicles', 2600]],
    may: [['statutory', 0], ['insurance', 18000], ['licences', 2600], ['office', 650], ['rent', 3400], ['electricity', 780], ['meals', 1500], ['security', 3900], ['accounting', 900], ['internet', 380]] },
  { season: 'yearend', amp: 1, staff: [6, 20], pay: 2300,
    must: [['stock', 19000, 'Paper and ink'], ['electricity', 3900], ['rent', 5600], ['wages', 0], ['leasing', 4400], ['courier', 1500], ['repairs', 1300]],
    may: [['statutory', 0], ['software', 750], ['insurance', 4200], ['internet', 340], ['office', 300], ['waste', 420], ['accounting', 650], ['ads', 600], ['water', 160]] },
  { season: 'school', amp: 1, staff: [5, 26], pay: 2400,
    must: [['wages', 0, 'Teachers and staff'], ['rent', 6800], ['electricity', 1900], ['stock', 2600, 'Books and materials'], ['ads', 1800], ['internet', 420]],
    may: [['statutory', 0], ['cleaning', 1100], ['software', 640], ['repairs', 500], ['licences', 900], ['water', 130], ['meals', 450], ['accounting', 500], ['training', 800], ['office', 420]] },
  { season: 'flat', amp: 1, staff: [6, 30], pay: 6200,
    must: [['wages', 0], ['software', 4800, 'Cloud and software'], ['rent', 8200], ['travel', 3600], ['internet', 780], ['electricity', 1500]],
    may: [['statutory', 0], ['ads', 2200], ['training', 1800], ['accounting', 1500], ['meals', 900], ['insurance', 9500], ['office', 700], ['leasing', 1900], ['cleaning', 850]] },
  { season: 'festive', amp: 0.45, staff: [10, 40], pay: 2600,
    must: [['fuel', 34000, 'Diesel'], ['vehicles', 11500], ['wages', 0], ['insurance', 26000, 'Insurance and road tax'], ['rent', 6200], ['cards', 2900, 'Tolls and port charges']],
    may: [['statutory', 0], ['licences', 3600], ['software', 900], ['subcon', 13000, 'Outside lorries'], ['electricity', 900], ['internet', 460], ['security', 3600], ['leasing', 8500, 'Lorry hire purchase'], ['meals', 800], ['office', 360]] },
  { season: 'flat', amp: 1, staff: [4, 15], pay: 3200,
    must: [['stock', 21000, 'Medicine and supplies'], ['wages', 0], ['rent', 6100], ['electricity', 1450], ['waste', 650, 'Clinical waste'], ['software', 480]],
    may: [['statutory', 0], ['subcon', 4800, 'Locum doctors'], ['cleaning', 750], ['licences', 1500], ['insurance', 7800], ['internet', 280], ['water', 110], ['accounting', 550], ['repairs', 450], ['office', 380], ['cards', 520]] },
  { season: 'harvest', amp: 1, staff: [10, 45], pay: 1900, weekly: true,
    must: [['wages', 0, 'Harvesters and workers'], ['fuel', 7800, 'Diesel'], ['courier', 9800, 'Fruit transport'], ['vehicles', 4300, 'Tractor upkeep'], ['stock', 17500, 'Fertiliser and chemicals', 'flat']],
    may: [['statutory', 0], ['repairs', 2300, 'Road and drain repairs', 'rain'], ['hire', 3600], ['insurance', 8200], ['licences', 2100], ['meals', 1900], ['electricity', 650], ['accounting', 750], ['security', 3200]] },
  { season: 'monsoonSea', amp: 0.9, staff: [12, 45], pay: 1950,
    must: [['stock', 74000, 'Fish and prawns'], ['electricity', 17500], ['stockIce', 3800], ['wages', 0], ['packaging', 6100], ['water', 3300], ['courier', 7800, 'Cold transport']],
    may: [['statutory', 0], ['waste', 1300], ['licences', 3100], ['repairs', 4100], ['fuel', 2600], ['insurance', 15500], ['cleaning', 1700], ['pest', 850], ['internet', 330], ['rent', 9800]] },
  { season: 'festive', amp: 0.7, staff: [15, 60], pay: 2150,
    must: [['stock', 82000, 'Timber and boards'], ['electricity', 12800], ['wages', 0], ['packaging', 5400], ['courier', 8900, 'Freight'], ['repairs', 4600, 'Machine repairs'], ['fuel', 2300]],
    may: [['statutory', 0], ['rent', 16500], ['insurance', 21000], ['waste', 1400], ['security', 4100], ['water', 420], ['licences', 2300], ['leasing', 7200], ['software', 900], ['meals', 1400], ['travel', 2400]] },
  { season: 'festive', amp: 0.55, staff: [4, 18], pay: 2300,
    must: [['stock', 24500, 'Spare parts'], ['wages', 0], ['rent', 4700], ['electricity', 1350], ['waste', 420, 'Used oil disposal'], ['office', 260]],
    may: [['statutory', 0], ['leasing', 2100], ['software', 320], ['water', 240], ['internet', 240], ['ads', 620], ['insurance', 3900], ['meals', 520], ['fuel', 650], ['cards', 480]] },
  { season: 'festive', amp: 0.85, staff: [5, 24], pay: 2100,
    must: [['stock', 57000, 'Goods for resale'], ['wages', 0], ['rent', 9200], ['electricity', 3100], ['cards', 1900], ['courier', 4100], ['packaging', 1500]],
    may: [['statutory', 0], ['ads', 3400], ['software', 680], ['security', 2900], ['internet', 330], ['insurance', 5400], ['cleaning', 700], ['licences', 800], ['fuel', 900], ['office', 340], ['repairs', 700]] },
  { season: 'yearend', amp: 0.8, staff: [4, 18], pay: 2700,
    must: [['subcon', 21000, 'Freelance crew'], ['hire', 13500, 'Stage and sound hire'], ['wages', 0], ['fuel', 1500], ['rent', 3900], ['travel', 2700]],
    may: [['statutory', 0], ['stock', 7200, 'Decorations and printing'], ['ads', 1600], ['insurance', 4600], ['software', 410], ['internet', 310], ['electricity', 780], ['vehicles', 850], ['meals', 1200], ['accounting', 480]] },
];
LIB.stockIce = { ...LIB.gas, name: 'Ice', payees: ['*Ice Factory'] };

const NEW_CATS: Cat[] = [
  ['software', 900, 'E-invoicing service'], ['leasing', 1800, 'Solar panel lease'], ['subcon', 5200, 'Consultants'],
  ['courier', 1500, 'Online shop delivery'], ['ads', 2100, 'Trade fairs and promotion'], ['cleaning', 1300, 'Gardening and grounds'],
  ['security', 2400, 'Alarm and CCTV monitoring'], ['meals', 1100, 'Staff canteen'], ['rent', 2100, 'Store room rent'],
];

const FIRST = ['Seri', 'Maju', 'Borneo', 'Kota', 'Sinar', 'Utara', 'Delima', 'Wira', 'Lestari', 'Chop Lee', 'Wong Brothers', 'Perdana Jati', 'Gemilang', 'Anggerik', 'Tiga Rakan', 'Kinabatu', 'Selasih', 'Lim Kee', 'Rahman', 'Muthu', 'Bayu', 'Rimbun'];
const LEGAL = [' Sdn Bhd', ' Sdn Bhd', ' Enterprise', ''];

// ---------- one company ----------

type Row = Company['rows'][number] & { t: number };
type Extra = { from: number; share: number; payee: string };
type Live = {
  key: string;
  lib: Lib;
  name: string;
  base: number;
  season: string;
  payees: string[];
  shares: number[];
  amp: number;
  vol: number[]; // planned changes in quantity
  price: number[]; // planned changes in price
  extras: Extra[]; // a second outlet, lorry, unit...
  swap?: { from: number; payee: string };
  heads?: number[]; // people hired on top
  start: number;
  day: number;
  special: boolean; // already carries a planned event
  rising: boolean;
  after: ((rows: Row[]) => Row[])[];
};

function company(seed: string, index: number): Company {
  const r = makeRng(`${seed}|second-blind|${index}`);
  const trade = r.pick(TRADES);

  const endAt = 2025 * 12 + r.int(0, 23);
  const cal = Array.from({ length: N }, (_, t) => {
    const at = endAt - (N - 1) + t;
    return { y: Math.floor(at / 12), m: at % 12 };
  });
  const months = cal.map((c) => `${c.y}-${String(c.m + 1).padStart(2, '0')}`);

  const scale = Math.min(4.5, Math.max(0.35, Math.exp(0.6 * r.norm())));
  const staff = Math.max(3, Math.round((trade.staff[0] + trade.staff[1]) / 2 * Math.sqrt(scale) * r.range(0.6, 1.2)));
  const festive: Festive = { raya: r.range(0.3, 1.1), cny: r.range(0.2, 1) };

  const fast = r.chance(0.09);
  const yearly = fast ? r.range(0.2, 0.32) : Math.max(-0.12, Math.min(0.16, 0.05 + 0.055 * r.norm()));
  const size = cal.map((_, t) => Math.pow(1 + yearly, t / 12));
  // Good and bad months that the whole business shares.
  const mood: number[] = [];
  cal.forEach((_, t) => mood.push((t ? mood[t - 1] * 0.5 : 0) + 0.03 * r.norm()));

  const name = (pattern: string): string =>
    pattern.startsWith('*') ? `${r.pick(FIRST)} ${pattern.slice(1)}${pattern.startsWith('*&') ? '' : r.pick(LEGAL)}` : pattern;

  const live = (cat: Cat, start = 0): Live => {
    const lib = LIB[cat[0]];
    const many = lib.kind === 'orders' ? r.int(1, Math.min(5, lib.payees.length + 1)) : lib.payees.length;
    const payees = Array.from({ length: many }, (_, i) => name(lib.payees[i % lib.payees.length]));
    const weights = payees.map(() => r.range(0.3, 1));
    const sum = weights.reduce((a, b) => a + b, 0);
    return {
      key: cat[0], lib, name: cat[2] ?? lib.name, base: cat[1] * Math.pow(scale, 0.85) * r.range(0.7, 1.35),
      season: cat[3] ?? trade.season, payees: [...new Set(payees)], shares: weights.map((w) => w / sum),
      amp: trade.amp * r.range(0.6, 1.25), vol: Array(N).fill(1), price: Array(N).fill(1), extras: [],
      start, day: r.int(2, 26), special: start > 0, rising: false, after: [],
    };
  };

  const may = [...trade.may];
  for (let i = may.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [may[i], may[j]] = [may[j], may[i]];
  }
  const wanted = r.int(2, 8);
  const cats = [...trade.must, ...may.slice(0, wanted)].slice(0, 14).map((c) => live(c));
  const byKey = (key: string) => cats.find((c) => c.key === key);

  const rises: Company['rises'] = [];
  const odd: Company['odd'] = [];
  const from = (t: number, list: number[], f: number) => {
    for (let i = t; i < N; i++) list[i] *= f;
  };
  const mark = (c: Live, kind: string) => {
    c.special = true;
    if (!odd.some((o) => o.category === c.name && o.kind === kind)) odd.push({ category: c.name, kind });
  };
  const riseIn = (c: Live, t: number, factor: number) => {
    c.special = true;
    c.rising = true;
    rises.push({ category: c.name, from: months[t], factor: Math.round(factor * 100) / 100 });
  };

  const hire = (t: number, share: number) => {
    const wages = byKey('wages')!;
    const now = Math.max(1, Math.round(staff * Math.pow(size[t], wages.lib.grow)));
    const more = Math.ceil(now * (share - 1));
    wages.heads = Array.from({ length: N }, (_, i) => (i >= t ? more : 0));
    const factor = (now + more) / now;
    riseIn(wages, t, factor);
    const contributions = byKey('statutory');
    if (contributions) riseIn(contributions, t + 1, factor); // paid the month after
  };

  // ----- lasting rises -----
  const lift = (c: Live, t: number, f: number, how: string) => {
    if (how === 'price') from(t, c.price, f);
    if (how === 'volume') from(t, c.vol, f);
    if (how === 'extra') c.extras.push({ from: t, share: f - 1, payee: c.key === 'rent' || c.key === 'security' ? name(c.lib.payees[0]) : r.pick(c.payees) });
    if (how === 'switch') {
      from(t, c.price, f);
      c.swap = { from: t, payee: name(c.lib.payees[0]) };
    }
    if (how === 'leak') {
      from(t, c.vol, f);
      if (t < LAST3) c.vol[t] = 1 + (f - 1) * r.range(0.5, 0.9); // found out only once it got worse
    }
    riseIn(c, t, f);
  };
  if (r.chance(0.25)) {
    const canRise = cats.filter((c) => c.lib.rise);
    if (byKey('rent') && r.chance(0.16)) {
      const t = N - r.int(4, 7); // a new outlet
      lift(byKey('rent')!, t, r.range(1.45, 2), 'extra');
      hire(t, r.range(1.4, 1.75));
      for (const key of ['electricity', 'water', 'internet', 'cleaning']) {
        const c = byKey(key);
        if (c) lift(c, t, r.range(1.4, 1.9), 'extra');
      }
    } else {
      const times = r.chance(0.12) ? 2 : 1;
      for (let i = 0; i < times; i++) {
        const c = r.pick(canRise.filter((x) => !x.rising));
        if (c.key === 'wages') hire(N - r.int(4, 7), r.range(1.4, 1.75));
        else {
          const { lo, hi, how } = c.lib.rise!;
          lift(c, N - r.int(3, 7), lo + (hi - lo) * Math.pow(r.u(), 1.4), r.pick(how));
        }
      }
    }
  }

  // ----- things that only look like one -----
  const free = (...kinds: Kind[]) => cats.filter((c) => !c.special && kinds.includes(c.lib.kind));
  const move = (c: Live, src: number, dst: number) =>
    c.after.push((rows) =>
      rows.map((row) => {
        if (row.t !== src) return row;
        const top = daysIn(cal[dst].y, cal[dst].m);
        return { ...row, t: dst, month: months[dst], day: dst > src ? Math.min(top, Math.max(1, row.day - 4)) : top - (row.day % 3) };
      }));
  const events: { w: number; can: () => Live[]; go: (c: Live) => void }[] = [
    { w: 5, can: () => free('orders', 'sporadic', 'bill'), go: (c) => {
      const t = r.int(LAST3, N - 1);
      const cents = Math.round(c.base * r.range(1.2, 4.5)) * 100;
      const payee = r.pick(c.payees);
      c.after.push((rows) => [...rows, { t, month: months[t], day: r.int(3, 27), payee, category: c.name, cents }]);
      mark(c, 'single big bill');
    } },
    { w: 3, can: () => free('bill', 'fixed'), go: (c) => {
      const dst = r.int(LAST3, N - 1);
      const back = r.chance(0.25) ? 2 : 1;
      for (let i = 1; i <= back; i++) move(c, dst - i, dst);
      mark(c, 'late bills paid together');
    } },
    { w: 1.5, can: () => free('fixed', 'bill'), go: (c) => {
      const dst = r.int(LAST3 - 1, N - 2);
      move(c, dst + 1, dst);
      mark(c, 'paid early');
    } },
    { w: 2.5, can: () => free('orders').filter((c) => c.lib.link > 0.5), go: (c) => {
      const t = r.int(LAST3, N - 1);
      c.vol[t] *= r.range(1.7, 2.4);
      if (t + 1 < N) c.vol[t + 1] *= r.range(0.3, 0.6);
      mark(c, 'stocked up once');
    } },
    { w: 3.5, can: () => free('orders', 'bill'), go: (c) => {
      const end = r.int(LAST3 - 1, N - 2);
      const f = r.range(1.45, 2.5);
      for (let t = end - r.int(1, 3); t <= end; t++) c.vol[t] *= f;
      mark(c, 'short bump that is over');
    } },
    { w: 3.5, can: () => free('orders', 'bill'), go: (c) => {
      from(N - r.int(1, 2), r.chance(0.5) ? c.vol : c.price, r.range(1.4, 2.5));
      mark(c, 'only just begun');
    } },
    { w: 2, can: () => free('orders', 'bill'), go: (c) => {
      const f = r.range(0.4, 0.7);
      const a = r.int(7, 9);
      for (let t = a; t < a + r.int(4, 6) && t < 14; t++) c.vol[t] *= f;
      mark(c, 'unusually quiet last year');
    } },
    { w: 1.5, can: () => free('orders', 'bill', 'fixed'), go: (c) => {
      const back = N - r.int(3, 4);
      const f = r.chance(0.5) ? 0 : r.range(0.2, 0.55);
      for (let t = back - r.int(2, 4); t < back; t++) c.vol[t] *= f;
      mark(c, 'back to normal after a pause');
    } },
    { w: 1.5, can: () => free('orders', 'bill'), go: (c) => {
      from(r.int(7, 11), c.price, r.range(1.35, 1.8));
      mark(c, 'older step, long the usual');
    } },
    { w: 3, can: () => free('orders', 'bill', 'fixed'), go: (c) => {
      from(N - r.int(3, 8), c.price, r.range(1.05, 1.15));
      mark(c, 'small price change');
    } },
    { w: 1, can: () => free('yearly').filter((c) => c.key === 'insurance'), go: (c) => {
      const t0 = N - r.int(4, 6);
      const parts = 10;
      const each = Math.round((c.base * r.range(1, 1.06)) / parts) * 100;
      c.after.push(() => {
        const out: Row[] = [];
        const payee = c.payees[0];
        out.push({ t: t0 - 12, month: months[t0 - 12], day: c.day, payee, category: c.name, cents: Math.round(c.base) * 100 });
        for (let t = t0; t < N && t < t0 + parts; t++) out.push({ t, month: months[t], day: c.day, payee, category: c.name, cents: each });
        return out;
      });
      mark(c, 'yearly bill now paid in instalments');
    } },
  ];
  const howMany = r.pick([0, 0, 1, 1, 1, 2, 2, 3]);
  for (let i = 0; i < howMany; i++) {
    const open = events.filter((e) => e.can().length);
    if (!open.length) break;
    let at = r.u() * open.reduce((a, e) => a + e.w, 0);
    const chosen = open.find((e) => (at -= e.w) < 0) ?? open[0];
    chosen.go(r.pick(chosen.can()));
  }
  if (cats.length < 15 && r.chance(0.12)) {
    const cat = r.pick(NEW_CATS.filter((n) => !cats.some((c) => c.name === n[2])));
    const c = live(cat, N - r.int(2, 6));
    cats.push(c);
    mark(c, 'new category');
  }

  // ----- the payments -----
  const bonusAt = r.pick(['none', 'dec', 'raya', 'cny']);
  const bonus = r.range(0.25, 1);
  const rows: Row[] = [];
  const paid = Array(N).fill(0); // wages by month, for the contributions
  const ordered = [...cats].sort((a, b) => Number(a.lib.kind === 'statutory') - Number(b.lib.kind === 'statutory'));

  for (const c of ordered) {
    const { lib } = c;
    let mine: Row[] = [];
    const put = (t: number, day: number, payee: string, ringgit: number) => {
      const cents = Math.round(ringgit * 100);
      if (cents < 100) return;
      const d = Math.min(daysIn(cal[t].y, cal[t].m), Math.max(1, Math.round(day)));
      mine.push({ t, month: months[t], day: d, payee, category: c.name, cents });
    };
    const strength: Record<number, number> = {};
    const busy = cal.map(({ y, m }, t) => {
      strength[y] ??= Math.exp(0.1 * r.norm());
      let s = 1 + season(c.season, y, m, festive) * c.amp * lib.link * strength[y];
      if (lib.own && lib.own !== c.season) s *= 1 + season(lib.own, y, m, festive) * strength[y];
      return Math.max(0.15, s) * Math.pow(size[t], lib.grow) * Math.exp(mood[t] * lib.grow);
    });
    let drift = 0;
    const wander = cal.map(() => (drift = drift * 0.6 + lib.sigma * 0.12 * r.norm()));
    const supplier = (t: number, i: number) => (c.swap && t >= c.swap.from ? c.swap.payee : c.payees[i % c.payees.length]);
    const pickPayee = (t: number) => {
      let at = r.u();
      return supplier(t, Math.max(0, c.shares.findIndex((s) => (at -= s) < 0)));
    };
    const added = (t: number) => c.extras.filter((e) => t >= e.from);

    if (lib.kind === 'bill') {
      const accounts = c.payees.length;
      for (let t = c.start; t < N; t++) {
        const level = c.base * busy[t] * c.vol[t] * c.price[t] * Math.exp(wander[t]);
        for (let i = 0; i < accounts; i++) put(t, c.day + i * 2 + r.range(-2, 3), supplier(t, i), level * c.shares[i] * Math.exp(lib.sigma * r.norm()));
        for (const e of added(t)) put(t, c.day + r.range(1, 6), e.payee, level * e.share * Math.exp(lib.sigma * 1.3 * r.norm()));
      }
      // Now and then a bill is simply paid the month after.
      for (let t = 1; t < N - 1; t++) {
        if (!r.chance(0.012) || (c.rising && t >= N - 9) || (c.special && t >= N - 9)) continue;
        move(c, t, t + 1);
        if (t + 1 >= LAST3) mark(c, 'late bills paid together');
        t += 2;
      }
    } else if (lib.kind === 'fixed') {
      const renew = r.int(0, 11);
      const step = r.chance(0.5) ? r.range(0.02, 0.07) : 0;
      const parts = c.payees.slice(0, Math.max(1, lib.n));
      for (let t = c.start; t < N; t++) {
        const value = c.base * Math.pow(1 + step, Math.floor((t + 12 - renew) / 12)) * c.vol[t] * c.price[t];
        const tidy = (x: number) => (x > 1000 ? Math.round(x / 10) * 10 : Math.round(x));
        parts.forEach((_, i) => put(t, c.day + i * 3, supplier(t, i), tidy(value / parts.length)));
        for (const e of added(t)) put(t, c.day + 1, e.payee, tidy(value * e.share));
      }
    } else if (lib.kind === 'payroll') {
      const pay = trade.pay * r.range(0.9, 1.25);
      let gap = 0;
      for (let t = 0; t < N; t++) {
        const { y, m } = cal[t];
        if (gap > 0) gap--;
        else if (staff > 4 && r.chance(0.08)) gap = r.int(1, 3); // someone left, not yet replaced
        const people = Math.max(1, Math.round(staff * Math.pow(size[t], lib.grow))) + (c.heads?.[t] ?? 0) - (gap > 0 ? 1 : 0);
        const overtime = 1 + (busy[t] / Math.pow(size[t], lib.grow) - 1) + lib.sigma * r.norm();
        const month = people * pay * Math.pow(1.03, Math.floor(t / 12)) * overtime;
        if (trade.weekly) {
          for (let d = 1; d <= daysIn(y, m); d++) {
            if (new Date(Date.UTC(y, m, d)).getUTCDay() === 6) put(t, d, c.payees[0], (month * 12) / 52 * (1 + 0.03 * r.norm()));
          }
        } else put(t, daysIn(y, m) - r.int(0, 3), c.payees[0], month);
        const when = bonusAt === 'dec' ? m === 11
          : bonusAt === 'raya' ? new Date(RAYA[y] - 7 * DAY).getUTCMonth() === m
          : bonusAt === 'cny' ? new Date(CNY[y] - 7 * DAY).getUTCMonth() === m : false;
        if (when) put(t, 20, 'Staff bonus', people * pay * bonus);
      }
      for (const row of mine) paid[row.t] += row.cents / 100;
      if (bonusAt !== 'none' && mine.some((row) => row.payee === 'Staff bonus' && row.t >= LAST3)) odd.push({ category: c.name, kind: 'yearly bonus' });
    } else if (lib.kind === 'statutory') {
      const tax = trade.pay > 4000 ? 0.06 : 0.012;
      for (let t = 0; t < N; t++) {
        const wage = paid[Math.max(0, t - 1)];
        [0.235, 0.024, tax].forEach((rate, i) => put(t, 12 + r.int(0, 3), c.payees[i], wage * rate));
      }
    } else if (lib.kind === 'orders') {
      const usual = Math.max(2, lib.n * Math.pow(scale, 0.35));
      const middle = Math.exp(-0.5 * lib.sigma * lib.sigma);
      for (let t = c.start; t < N; t++) {
        const flow = usual * busy[t] * c.vol[t];
        if (flow === 0) continue;
        const count = Math.max(c.rising || usual > 4 ? 1 : 0, Math.round(flow + 0.6 * Math.sqrt(flow) * r.norm()));
        const each = (c.base / usual) * c.price[t] * Math.exp(wander[t]) * middle;
        for (let i = 0; i < count; i++) put(t, r.int(1, 30), pickPayee(t), each * Math.exp(lib.sigma * r.norm()));
      }
    } else if (lib.kind === 'sporadic') {
      const middle = Math.exp(-0.5 * lib.sigma * lib.sigma);
      for (let t = c.start; t < N; t++) {
        const count = r.poisson(lib.n * busy[t]);
        for (let i = 0; i < count; i++) put(t, r.int(1, 30), pickPayee(t), Math.round((c.base / lib.n) * middle * Math.exp(lib.sigma * r.norm()) * 10) / 10);
      }
    } else if (lib.kind === 'yearly') {
      const due = c.payees.slice(0, r.int(1, c.payees.length)).map((payee) => ({ payee, m: r.int(0, 11), w: r.range(0.5, 1) }));
      const sum = due.reduce((a, d) => a + d.w, 0);
      const planned = c.special;
      for (const d of due) {
        for (let t = 0; t < N; t++) {
          if (cal[t].m !== d.m) continue;
          put(t, c.day + r.int(-1, 2), d.payee, Math.round((c.base * d.w) / sum * (1 + lib.sigma * r.norm())));
          if (t >= LAST3 && !planned) mark(c, 'yearly payment');
        }
      }
    } else if (lib.kind === 'retainer') {
      const auditMonth = r.int(0, 11);
      for (let t = 0; t < N; t++) {
        put(t, c.day, c.payees[0], Math.round(c.base / 10) * 10);
        if (cal[t].m !== auditMonth) continue;
        put(t, c.day + 3, c.payees[0], Math.round((c.base * r.range(5, 7)) / 50) * 50);
        if (t >= LAST3) mark(c, 'yearly payment');
      }
    } else {
      const phase = r.int(0, 2);
      for (let t = phase; t < N; t += 3) put(t, c.day, c.payees[0], Math.round(c.base));
    }

    for (const change of c.after) mine = change(mine);
    rows.push(...mine);

    // A season planned to be high in the months looked at.
    if (!c.rising && lib.link > 0 && ['bill', 'orders'].includes(lib.kind)) {
      const planned = cal.slice(LAST3).map(({ y, m }) => season(c.season, y, m, festive) * c.amp * lib.link);
      if (planned.reduce((a, b) => a + b, 0) / 3 > 0.18) odd.push({ category: c.name, kind: 'busy season' });
    }
    if (fast && !c.rising && lib.grow >= 0.7) odd.push({ category: c.name, kind: 'growing business' });
  }

  rows.sort((a, b) => a.t - b.t || a.day - b.day || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  return {
    id: `co-${String(index + 1).padStart(4, '0')}`,
    months,
    rows: rows.map(({ month, day, payee, category, cents }) => ({ month, day, payee, category, cents })),
    rises,
    odd,
  };
}

export function companies(seed: string, count: number): Company[] {
  return Array.from({ length: count }, (_, i) => company(seed, i));
}
