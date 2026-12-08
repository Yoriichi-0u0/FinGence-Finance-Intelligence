import { KIND, type Half, type StitchKind } from '@/lib/woven/stitches';

/**
 * One stitch as an icon, from 18 px in a table row to 160 px beside an open record: the bank is the top half and the books
 * the bottom half, drawn by the same rules as the cloth. It takes the colour of the text around it, or a thread of its own.
 * Always put the kind's name beside it; the picture alone is not read out.
 */
export function Stitch({ kind, size = 22, thread, className = '' }: { kind: StitchKind; size?: number; thread?: number; className?: string }) {
    const { top, bottom, apart } = KIND[kind], lines = size > 90 ? 13 : size > 40 ? 7 : 4, pitch = 50 / lines;
    const half = (direction: -1 | 1, look: Half) => {
        if (look === 'none') return null;
        const x = 50 + (apart ? direction * 14 : 0), reach = apart ? 33 : 46; // A stitch pulled apart is narrower, so both halves stay in the square.
        let d = '';
        for (let i = 0; i < lines; i++) {
            if (look === 'draft' && i % 2) continue;
            const off = pitch * (i + 0.5), wide = reach * (1 - off / 50) + 3;
            d += `M${(x - wide).toFixed(1)} ${(50 + direction * off).toFixed(1)}H${(x + wide).toFixed(1)}`;
        }
        return <path d={d} strokeWidth={(pitch * (look === 'draft' ? 0.42 : 0.66)).toFixed(2)} opacity={look === 'draft' ? 0.8 : look === 'faint' ? 0.4 : undefined} />;
    };
    return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 100 100" className={`shrink-0 ${className}`} style={thread === undefined ? undefined : { color: `var(--thread-${thread + 1})` }} fill="none" stroke="currentColor">
        {half(-1, top)}{half(1, bottom)}
    </svg>;
}
