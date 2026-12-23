/**
 * Where every stitch sits in the cloth. Time runs left to right, each payee has a row, and a stitch grows with the square
 * root of its amount, so its area tells the size. Pure geometry: the component only draws it.
 *
 * A stitch is a diamond of short threads. Its top half is the bank record and its bottom half the books', each at its own
 * date, so a record the two sides hold on different days is visibly pulled apart.
 */
import { centsOf, dateOf, KIND, type Half, type Stitch, type Woven } from './stitches';

/** A drawn half: -1 is the bank's, above the row's middle, and 1 the books', below it. */
export type HalfMark = { side: -1 | 1; x: number; look: Exclude<Half, 'none'> };
/** `halves` is what the cloth draws; `held` is every record the two sides really hold, whatever was concluded about it. */
export type Mark = { stitch: Stitch; x: number; y: number; half: number; wide: number; halves: HalfMark[]; held: HalfMark[] };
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

/** The threads of these marks, on both sides or on one. Pure, and the same every time. */
export function strandsOf(marks: Mark[], only?: HalfMark['side']): Strand[] {
    const paths = new Map<string, string[]>();
    const draw = (thread: number, look: Strand['look'], d: string) => { const key = `${thread}:${look}`; if (!paths.has(key)) paths.set(key, []); paths.get(key)!.push(d); };
    // Large stitches first, so a small one that shares its place stays visible on top.
    [...marks].sort((a, b) => b.half - a.half || a.stitch.id.localeCompare(b.stitch.id)).forEach((m, n) => {
        const { stitch: s, half, wide } = m, random = grain(n * 7919 + 11);
        for (const { side, x: cx, look } of m.halves) {
            let line = 0;
            for (let o = PITCH / 2; o < half; o += PITCH, line++) {
                const w1 = wide * (1 - o / half) + 0.8 + (look === 'whole' ? random() * 1.5 : 0), yy = r1((Math.floor((m.y + side * o) / PITCH) + 0.5) * PITCH);
                if (look === 'draft' && line % 2) continue;
                const thick = look === 'whole' ? (random() < 0.5 ? 'strong' : 'soft') : look;
                // Left out only here, after the chances are drawn, so one side alone has the same threads as in the whole cloth.
                if (!only || side === only) draw(s.thread, thick, `M${r1(cx - w1)} ${yy}H${r1(cx + w1)}`);
            }
        }
    });
    return [...paths].map(([key, d]) => ({ thread: Number(key.split(':')[0]), look: key.split(':')[1] as Strand['look'], d: d.join('') }));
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

    const halvesOf = (s: Stitch): HalfMark[] => {
        const { top, bottom } = KIND[s.kind], out: HalfMark[] = [];
        if (s.bank && top !== 'none') out.push({ side: -1, x: x(s.bank.date), look: top });
        // A prepared entry is not in the books yet, so it sits under the bank record it answers.
        if (bottom === 'draft') out.push({ side: 1, x: x(dateOf(s)), look: 'draft' });
        // Both sides of an open difference hold something, and still it is not a whole stitch.
        else for (const b of s.books) out.push({ side: 1, x: x(b.date), look: s.kind === 'apart' || (s.kind === 'loose' && s.bank) ? 'faint' : 'whole' });
        return out;
    };
    const marks = w.stitches.map((s): Mark => ({ stitch: s, x: x(dateOf(s)), y: row.get(s.payee)!, half: halfOf(s), wide: wideOf(s), halves: halvesOf(s), held: [...(s.bank ? [{ side: -1 as const, x: x(s.bank.date), look: 'whole' as const }] : []), ...s.books.map(b => ({ side: 1 as const, x: x(b.date), look: 'whole' as const }))] }));
    const loose = grain(5);
    let warp = '';
    for (let yy = PITCH / 2; yy < height; yy += PITCH) warp += `M${r1(loose() * EDGE * 0.9)} ${r1(yy)}H${r1(width - loose() * EDGE * 0.9)}`;
    return { width, height, pitch: PITCH, marks, strands: strandsOf(marks), warp, groups, months };
}

/**
 * The stitch under a point, with a little reach around the small ones. Each half is measured where it is drawn, and its
 * empty side counts double, so a place belongs to the record that is there.
 */
export function stitchAt(l: Layout, px: number, py: number): Mark | null {
    let best: Mark | null = null, nearest = 1.7;
    for (const m of l.marks) for (const h of m.halves) {
        const down = (py - m.y) * h.side, distance = Math.abs(px - h.x) / Math.max(m.wide, 5) + (down < 0 ? -2 * down : down) / Math.max(m.half, 6);
        if (distance < nearest) { nearest = distance; best = m; }
    }
    return best;
}

/** A line around every half of a stitch, as an SVG path. */
export function outline(m: Mark, gap = 5): string {
    const xs = m.halves.map(h => h.x), top = m.halves.filter(h => h.side === -1).map(h => h.x), bottom = m.halves.filter(h => h.side === 1).map(h => h.x).sort((a, b) => b - a);
    const points = [[Math.min(...xs) - m.wide - gap, m.y], ...(top.length ? top : [m.x]).map(x => [x, m.y - m.half - gap]), [Math.max(...xs) + m.wide + gap, m.y], ...(bottom.length ? bottom : [m.x]).map(x => [x, m.y + m.half + gap])];
    return `M${points.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}Z`;
}

/** Something open, tied to its stitch: a ring around the stitch, a string, where its tag stands over the cloth, and where along the tag (`tie`) the string is tied. */
export type Hung = { id: string; left: number; width: number; tie: number; ring: { x: number; y: number; r: number }; string: string };
/** The room for the month names over the cloth, how far over those the tags end, and how far above a tag's lower edge its string is tied. */
export const MONTHS = 28, RISE = 34, HOLE = 12;
/** A tag's width with room to spare, the least it can be beside others on a wide cloth and on a phone, and the gap between two. */
const TAG = 296, CORNER = 40, LEAST = 220, LEAST_NARROW = 140, TAG_GAP = 12, MOST = 3;

/** Where the note for a point goes: on the side with more room, and never wider than that side. */
export function notePlace(x: number, width: number): { maxWidth: number; left?: number; right?: number } {
    const maxWidth = Math.min(220, width / 2 - 12);
    return x > width / 2 ? { maxWidth, right: width - x + 12 } : { maxWidth, left: x + 12 };
}

/**
 * Tie the first few of `ids` that fit to the right of `from`, each as near over its stitch as the others allow. The tags
 * keep the order of their stitches, so no two strings have to cross. On a phone one tag alone is as wide as the cloth.
 */
export function hang(l: Layout, ids: string[], from: number): Hung[] {
    const room = l.width - from, least = room < 480 ? LEAST_NARROW : LEAST, fit = Math.max(1, Math.min(MOST, Math.floor((room + TAG_GAP) / (least + TAG_GAP))));
    const marks = ids.flatMap(id => l.marks.find(m => m.stitch.id === id) ?? []).slice(0, fit).sort((a, b) => a.x - b.x || a.y - b.y);
    const width = Math.min(room < 480 && marks.length === 1 ? room : TAG, (room - TAG_GAP * (marks.length - 1)) / marks.length), step = width + TAG_GAP;
    const left = marks.map(m => Math.max(from, m.x - width / 2));
    for (let i = 1; i < left.length; i++) left[i] = Math.max(left[i], left[i - 1] + step);
    for (let i = left.length - 1, limit = l.width - width; i >= 0; i--, limit -= step) left[i] = Math.min(left[i], limit);
    return marks.map((m, i) => {
        // Tied as near over the stitch as the tag reaches. A string goes sideways only in the gap over the month names, all at the same
        // heights, so two never cross; then it falls straight and covers as little of the cloth as it can.
        const x = Math.max(left[i] + CORNER, Math.min(m.x, left[i] + width - CORNER)), y = -(MONTHS + RISE + HOLE), r = Math.max(m.wide, m.half, 6) + 4, across = -MONTHS - 4, bend = (across - y) * 0.6;
        return {
            id: m.stitch.id, left: r1(left[i]), width: r1(width), tie: r1(x), ring: { x: r1(m.x), y: r1(m.y), r: r1(r) },
            string: `M${r1(x)} ${r1(y)}C${r1(x)} ${r1(y + bend)} ${r1(m.x)} ${r1(across - bend)} ${r1(m.x)} ${r1(across)}V${r1(m.y - r)}`,
        };
    });
}
