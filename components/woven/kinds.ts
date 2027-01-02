import { THE_REST, type Woven } from '@/lib/woven/stitches';

/**
 * One kind of money has one color, wherever a page draws it: in the cloth, in the shares on Today, and in the band and the river on Analytics
 * (`thread` in lib/woven/stitches.ts). On black a kind has its thread; as a whole tile it has the block of the same color. Yellow is none of them:
 * it is what was kept. What has no thread of its own is gray, as everything else is in the cloth.
 */
export const REST = 5, KEPT = 'flat-yellow';
export const BLOCK = ['flat-blue', 'bg-[var(--flat-white)] text-[var(--on-bright)]', 'flat-violet', 'flat-cyan', 'bg-[var(--flat-bronze)] text-[var(--on-bright)]', 'bg-[var(--flat-gray)] text-[var(--on-bright)]'];
export const FILL = ['blue', 'white', 'violet', 'cyan', 'bronze', 'gray'].map(name => `var(--flat-${name})`);
/** The kind of a category in this run, by its name in the books. */
export const kindsOf = (woven: Pick<Woven, 'groups'> | null) => { const of = new Map(woven?.groups.flatMap(g => g.name === THE_REST ? [] : [[g.name, g.thread] as const])); return (name: string) => of.get(name) ?? REST; };
