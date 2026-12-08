/**
 * Where every stitch sits in the cloth. Time runs left to right, each payee has a row, and a stitch grows with the square
 * root of its amount, so its area tells the size. Pure geometry: the component only draws it.
 *
 * A stitch is a diamond of short threads. Its top half is the bank record and its bottom half the books', each at its own
 * date, so a record the two sides hold on different days is visibly pulled apart.
 */
import { centsOf, dateOf, KIND, type Half, type Stitch, type Woven } from './stitches';

export type Mark = { stitch: Stitch; x: number; y: number; half: number; wide: number };
/** Threads of one colour and strength, as one SVG path. */
export type Strand = { thread: number; look: 'strong' | 'soft' | 'draft' | 'faint'; d: string };
export type Layout = {
    width: number; height: number; pitch: number; marks: Mark[]; strands: Strand[]; warp: string;
    groups: { name: string; thread: number; y: number }[]; months: { month: string; x: number; width: number }[];
};

/** Rows a group may have before its smaller payees share the last one, so a long supplier list stays readable. */
const ROWS = 5;
const PITCH = 1.9, EDGE = 10, TOP = 4, GROUP_GAP = 6, TALLEST = 58, SMALLEST = 7;
/** No group is shorter than one line of text, so the names beside the cloth never touch. */
const NAME = 16;
/** A stitch's width for its height when there is room, and how far a thread's end may stray past it. */
const ASPECT = 1.18, FRAY = 2.4;
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
const monthStart = (month: string, later = 0) => { const [y, m] = month.split('-').map(Number); return Date.UTC(y, m - 1 + later, 1) / 86400000; };
const r1 = (n: number) => Math.round(n * 10) / 10;
/** A repeatable source of small irregularities, so the threads look woven and never change between two drawings. */
function grain(seed: number) {
    return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function layOut(w: Woven, width: number): Layout {
    // Cents become a plain number only here, to choose a size on screen.
    const root = (s: Stitch) => Math.sqrt(Math.abs(Number(centsOf(s))) / 100), largest = Math.max(1, ...w.stitches.map(root));
    const halfOf = (s: Stitch) => Math.max(PITCH * 1.6, (root(s) / largest) * (TALLEST / 2));
    const tallest = new Map<string, number>();
    for (const s of w.stitches) tallest.set(s.payee, Math.max(tallest.get(s.payee) ?? 0, halfOf(s)));

    const row = new Map<string, number>(), groups: Layout['groups'] = [];
    let y = TOP;
    for (const g of w.groups) {
        const top = y, alone = g.payees.length > ROWS ? g.payees.slice(0, ROWS - 1) : g.payees, shared = g.payees.slice(alone.length);
        for (const payees of [...alone.map(p => [p]), ...(shared.length ? [shared] : [])]) {
            const h = Math.max(SMALLEST, 2 * Math.max(...payees.map(p => tallest.get(p) ?? 0)) + 1);
            for (const p of payees) row.set(p, y + h / 2);
            y += h;
        }
        y = Math.max(y, top + NAME);
        groups.push({ name: g.name, thread: g.thread, y: r1((top + y) / 2) });
        y += GROUP_GAP;
    }
    const height = Math.ceil(y - GROUP_GAP + TOP);

    const from = monthStart(w.months[0]), days = monthStart(w.months.at(-1)!, 1) - from, biggest = Math.max(...w.stitches.map(halfOf));
    // Each end keeps just enough room that a large payment on the first or last day is whole, and a stitch is never wider
    // than the shortest month, so the same payment in two months stays two stitches on a phone.
    let left = EDGE, right = EDGE, inner = 0, aspect = 0;
    const at = (d: number) => left + (d / days) * inner, x = (iso: string) => at(day(iso) - from + 0.5), wideOf = (s: Stitch) => Math.max(2.2, halfOf(s) * aspect);
    for (let i = 0; i < 12; i++) {
        inner = width - left - right; aspect = Math.min(ASPECT, ((28 / days) * inner) / (2 * biggest));
        let over = 0, under = 0;
        for (const s of w.stitches) for (const r of [...(s.bank ? [s.bank] : []), ...s.books]) { const reach = wideOf(s) + FRAY; under = Math.max(under, reach - x(r.date)); over = Math.max(over, x(r.date) + reach - width); }
        if (under <= 0 && over <= 0) break;
        left += Math.max(0, under) * 1.1; right += Math.max(0, over) * 1.1;
    }
    const months: Layout['months'] = [];
    for (let i = 0; monthStart(w.months[0], i) < from + days; i++) {
        const start = monthStart(w.months[0], i), end = monthStart(w.months[0], i + 1);
        months.push({ month: new Date(start * 86400000).toISOString().slice(0, 7), x: r1(at(start - from)), width: r1(((end - start) / days) * inner) });
    }

    const marks = w.stitches.map((s): Mark => { const half = halfOf(s); return { stitch: s, x: x(dateOf(s)), y: row.get(s.payee)!, half, wide: wideOf(s) }; });
    const paths = new Map<string, string[]>();
    const draw = (thread: number, look: Strand['look'], d: string) => { const key = `${thread}:${look}`; if (!paths.has(key)) paths.set(key, []); paths.get(key)!.push(d); };
    // Large stitches first, so a small one that shares its place stays visible on top.
    [...marks].sort((a, b) => b.half - a.half || a.stitch.id.localeCompare(b.stitch.id)).forEach((m, n) => {
        const { stitch: s, half, wide } = m, random = grain(n * 7919 + 11), kind = KIND[s.kind];
        const halfStitch = (direction: -1 | 1, cx: number, look: Half) => {
            if (look === 'none') return;
            let line = 0;
            for (let o = PITCH / 2; o < half; o += PITCH, line++) {
                const w1 = wide * (1 - o / half) + 0.8 + (look === 'whole' ? random() * 1.5 : 0), yy = r1((Math.floor((m.y + direction * o) / PITCH) + 0.5) * PITCH);
                if (look === 'draft' && line % 2) continue;
                draw(s.thread, look === 'whole' ? (random() < 0.5 ? 'strong' : 'soft') : look, `M${r1(cx - w1)} ${yy}H${r1(cx + w1)}`);
            }
        };
        if (s.bank) halfStitch(-1, x(s.bank.date), kind.top);
        if (s.kind === 'apart') { for (const b of s.books) halfStitch(1, x(b.date), 'faint'); return; }
        if (kind.bottom === 'draft') halfStitch(1, m.x, 'draft');
        else for (const b of s.books) halfStitch(1, x(b.date), 'whole');
    });
    const loose = grain(5);
    let warp = '';
    for (let yy = PITCH / 2; yy < height; yy += PITCH) warp += `M${r1(loose() * EDGE * 0.9)} ${r1(yy)}H${r1(width - loose() * EDGE * 0.9)}`;
    return { width, height, pitch: PITCH, marks, strands: [...paths].map(([key, d]) => ({ thread: Number(key.split(':')[0]), look: key.split(':')[1] as Strand['look'], d: d.join('') })), warp, groups, months };
}

/** The stitch under a point, with a little reach around the small ones. */
export function stitchAt(l: Layout, px: number, py: number): Mark | null {
    let best: Mark | null = null, nearest = 1.7;
    for (const m of l.marks) {
        const distance = Math.abs(px - m.x) / Math.max(m.wide, 5) + Math.abs(py - m.y) / Math.max(m.half, 6);
        if (distance < nearest) { nearest = distance; best = m; }
    }
    return best;
}
