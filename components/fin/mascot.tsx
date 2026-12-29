'use client';
import { createContext, useContext, type CSSProperties } from 'react';
import { MessageSquareText } from 'lucide-react';
import type { Act } from '@/lib/fin/moves';

/**
 * The faces the mascot can show. Each is driven by a real signal (lib/fin/mood.ts): thinking while working, found when
 * something needs a look, unsure when a check failed, paused when the AI is off or at its limit, happy only when code
 * verified everything.
 */
export type FinMood = 'idle' | 'thinking' | 'happy' | 'found' | 'unsure' | 'paused' | /** Someone touched it: a friend's answer, and no word about any figure. */ 'petted' | /** Documents are being read. */ 'reading' | /** What it does while it waits on a card. */ Act;

/** One block of the drawing: its column, its row and its colour. */
type Block = [x: number, y: number, colour: keyof typeof COLOUR];
/** The body follows the theme, so Fin can be seen on a dark page; the face is the same in both. */
const COLOUR = { B: 'var(--fin)', D: 'var(--fin-edge)', L: '#86b8ff', W: '#eef5ff', P: '#f9a8d4', E: '#0f172a', S: '#ffffff', M: '#1e3a8a', A: 'var(--fin-alert, #f59e0b)', Z: 'var(--fin-sign, #8792b8)', Y: '#fbbf24' } as const;

/** A drawing as rows of colour letters, with its top left corner at (left, top) and a dot for an empty block. */
const rows = (lines: string[], left: number, top: number) => lines.flatMap((line, y) => [...line].flatMap((c, x): Block[] => (c === '.' ? [] : [[x + left, y + top, c as Block[2]]])));
/** Single blocks, counted from the body's own corner, as the face and arms are. */
const on = (colour: Block[2], ...at: [number, number][]) => at.map(([x, y]): Block => [x + 2, y + 5, colour]);
const both = (...at: [number, number][]) => [...at, ...at.map(([x, y]): [number, number] => [15 - x, y])];

const BODY = rows(['.........DDD....', '.......DDLD.....', '......DDLLDD....', '...BBBBBBBBBB...', '..BLLBBBBBBBBB..', '..BLBBBBBBBBBB..', '..BBBBBBBBBBBB..', '..BBBBBBBBBBBB..', '..BBBBWWWWBBBB..', '..BBWWWWWWWWBB..', '..BPPWWWWWWPPB..', '..BWWWWWWWWWWB..', '..BWWWWWWWWWWB..', '...BBBBBBBBBB...'], 2, 5);
const FEET = on('D', [4, 14], [5, 14], [10, 14], [11, 14]);
/** One foot down, the other lifted: two drawings that take turns while Fin walks. */
const STEP = [on('D', [4, 14], [5, 14]), on('D', [10, 14], [11, 14])];
/** Its feet in front of it, when it sits. */
const SEAT = on('D', [2, 14], [3, 14], [12, 14], [13, 14]);
const ARM = {
    leftDown: on('D', [1, 9], [0, 10], [1, 10], [0, 11]), rightDown: on('D', [14, 9], [15, 10], [14, 10], [15, 11]),
    leftUp: on('D', [1, 9], [0, 8], [1, 8], [0, 7]), rightUp: on('D', [14, 9], [15, 8], [14, 8], [15, 7]),
};
const BLINK = on('E', ...both([4, 8], [5, 8]));
/** The shine is drawn over the pupil: where two blocks share a place, the later one is seen. */
const EYES = {
    open: [...on('E', ...both([4, 6], [5, 6], [4, 7], [5, 7], [4, 8], [5, 8])), ...on('S', [5, 6], [11, 6])],
    wide: [...on('E', ...both([4, 5], [5, 5], [4, 6], [5, 6], [4, 7], [5, 7], [4, 8], [5, 8])), ...on('S', [5, 5], [11, 5], [4, 8], [10, 8])],
    aside: [...on('E', ...both([4, 7], [5, 7], [4, 8], [5, 8])), ...on('S', [4, 7], [10, 7])],
    down: [...on('E', ...both([4, 8], [5, 8], [4, 9], [5, 9])), ...on('S', [4, 9], [10, 9])],
    up: [...on('E', ...both([4, 5], [5, 5], [4, 6], [5, 6])), ...on('S', [5, 5], [11, 5])],
    happy: on('E', ...both([3, 8], [4, 7], [5, 7], [6, 8])),
    shut: on('E', ...both([3, 8], [4, 8], [5, 8])),
};
/** The paper it holds while it reads. */
const PAPER = rows(['DDDDDDDD', 'DSSSSSSD', 'DSZZZZSD', 'DSSSSSSD', 'DSZZZSSD'], 6, 14);
const MOUTH = { smile: on('M', [6, 10], [9, 10], [7, 11], [8, 11]), o: on('M', [7, 10], [8, 10], [7, 11], [8, 11]), laugh: [...on('M', [6, 10], [7, 10], [8, 10], [9, 10]), ...on('P', [7, 11], [8, 11])], flat: on('M', [7, 11], [8, 11]), wide: on('M', [7, 9], [8, 9], [6, 10], [7, 10], [8, 10], [9, 10], [7, 11], [8, 11]) };

/**
 * One pose for each mood. A pair of drawings takes turns while Fin moves, and only the first is shown while it is still.
 * Above the head: three dots while working, an amber "!" when it found something, a "?" when unsure, a "z" when paused and
 * a gold star when code has verified everything.
 */
const POSE: Record<FinMood, { eyes: Block[]; blinks: boolean; aside?: boolean; /** It sits: all of it one block lower, the feet in front. */ sits?: boolean; mouth: Block[]; arms?: Block[]; turns?: { name: 'wave' | 'arm'; first: Block[]; second: Block[] }; above?: { name: string; blocks: Block[] }[] }> = {
    idle: { eyes: EYES.open, blinks: true, mouth: MOUTH.smile, arms: ARM.leftDown, turns: { name: 'wave', first: ARM.rightDown, second: ARM.rightUp } },
    thinking: { eyes: EYES.open, blinks: true, aside: true, mouth: MOUTH.flat, turns: { name: 'arm', first: [...ARM.leftUp, ...ARM.rightDown], second: [...ARM.leftDown, ...ARM.rightUp] }, above: [15, 17, 19].map(x => ({ name: 'fin-dot', blocks: [[x, 4, 'Z']] })) },
    happy: { eyes: EYES.happy, blinks: false, mouth: MOUTH.laugh, arms: [...ARM.leftUp, ...ARM.rightUp], above: [{ name: 'fin-sparkle', blocks: rows(['.Y.', 'YYY', '.Y.'], 16, 3) }] },
    found: { eyes: EYES.wide, blinks: true, mouth: MOUTH.o, arms: [...ARM.leftDown, ...ARM.rightUp], above: [{ name: 'fin-alert', blocks: rows(['AA', 'AA', 'AA', '..', 'AA'], 17, 2) }] },
    unsure: { eyes: EYES.aside, blinks: true, aside: true, mouth: MOUTH.flat, arms: [...ARM.leftDown, ...ARM.rightDown], above: [{ name: 'fin-ask', blocks: rows(['ZZZ', '..Z', '.Z.', '...', '.Z.'], 16, 2) }] },
    reading: { eyes: EYES.aside, blinks: true, mouth: PAPER, arms: [...ARM.leftUp, ...ARM.rightUp], above: [15, 17, 19].map(x => ({ name: 'fin-dot', blocks: [[x, 4, 'Z']] })) },
    petted: { eyes: EYES.happy, blinks: false, mouth: MOUTH.smile, arms: [...ARM.leftUp, ...ARM.rightUp], above: [{ name: 'fin-heart', blocks: rows(['P.P', 'PPP', '.P.'], 16, 3) }] },
    looks: { eyes: EYES.down, blinks: false, aside: true, mouth: MOUTH.flat, arms: [...ARM.leftDown, ...ARM.rightDown] },
    points: { eyes: EYES.up, blinks: false, mouth: MOUTH.smile, arms: [...ARM.leftDown, ...ARM.rightUp] },
    sits: { eyes: EYES.open, blinks: true, sits: true, mouth: MOUTH.smile, arms: [...ARM.leftDown, ...ARM.rightDown] },
    yawns: { eyes: EYES.shut, blinks: false, sits: true, mouth: MOUTH.wide, arms: [...ARM.leftUp, ...ARM.rightUp] },
    paused: { eyes: EYES.shut, blinks: false, mouth: MOUTH.flat, arms: [...ARM.leftDown, ...ARM.rightDown], above: [{ name: 'fin-sleep', blocks: rows(['ZZZZ', '..Z.', '.Z..', 'ZZZZ'], 16, 2) }] },
};

/** Neighbouring blocks of one colour as one path, so no seam shows between them. */
function Blocks({ of }: { of: Block[] }) {
    const paths = new Map<Block[2], string>(), colours = new Map(of.map(([x, y, c]) => [`${x},${y}`, c]));
    for (let y = -1; y < 21; y++) for (let x = -1; x < 21; x++) {
        const c = colours.get(`${x},${y}`);
        if (!c) continue;
        let wide = 1;
        while (colours.get(`${x + wide},${y}`) === c) wide++;
        paths.set(c, `${paths.get(c) ?? ''}M${x} ${y}h${wide}v1h-${wide}z`);
        x += wide - 1;
    }
    return <>{[...paths].map(([c, d]) => <path key={c} fill={COLOUR[c]} d={d} />)}</>;
}

/** The shape of a drawing and one block more on every side, corners too, in white. */
const AROUND = [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => [i, j]));
const outlined = (of: Block[]) => of.flatMap(([x, y]) => AROUND.map(([i, j]): Block => [x + i, y + j, 'S']));

/**
 * Fin, in blocks: a small blue friend with a dorsal fin on top (hence the name), drawn on a 20 by 20 grid. It breathes,
 * blinks and now and then waves, works its arms while thinking and hops once when pleased; all of it stops when the
 * person prefers reduced motion or turns motion off. Decorative: the caller labels the control it sits in.
 * `onBand`: on the coloured band a blue Fin would sink into the blue, so there it has a white outline, like a sticker.
 */
export function FinMascot({ size = 40, mood = 'idle', hop = false, walks = false, faces = 0, onBand = false, className = '' }: { size?: number; mood?: FinMood; hop?: boolean; walks?: boolean; /** To which side it looks: 1 right, -1 left, all of it turned round. */ faces?: -1 | 0 | 1; onBand?: boolean; className?: string }) {
    const { eyes, blinks, aside, sits, mouth, arms, turns, above } = POSE[mood], low = (of: Block[]) => sits ? of.map(([x, y, c]): Block => [x, y + 1, c]) : of, feet = sits ? SEAT : FEET;
    // Blocks are sharp only when each is a whole number of screen pixels, on ordinary and high-density screens alike, so one
    // is always a whole point. The phone's tab face is too small for that and takes one and a half (see .fin-small). When all
    // 20 blocks do not fit, Fin itself fills the space and the sign above its head sticks out.
    const small = size < 28, block = small ? 1.5 : Math.round(size / 18), shown = size / block, [left, top, side] = shown < 19 ? [2, 4, 16] : [0, 0, 20], margin = (shown - side) / 2;
    return <svg aria-hidden="true" focusable="false" viewBox={`${left - margin} ${top - margin} ${shown} ${shown}`} width={size} height={size} shapeRendering="crispEdges" data-mood={mood} className={`fin-mascot fin-${mood} ${(hop && mood === 'happy') || mood === 'petted' ? 'fin-hop' : ''} ${walks ? 'fin-walks' : ''} ${small ? 'fin-small' : ''} ${onBand ? 'fin-on-band' : ''} shrink-0 overflow-visible ${className}`}>
        <g className="fin-jump"><g transform={faces === -1 ? 'translate(20 0) scale(-1 1)' : undefined}>
            {/* All of it lies behind all of Fin, and moves with the part it outlines. */}
            {onBand ? <g className="fin-outline">
                {walks ? STEP.map((foot, i) => <g key={i} className={`fin-step-${i + 1}`}><Blocks of={outlined(foot)} /></g>) : <Blocks of={outlined(feet)} />}
                <g className="fin-body">
                    <Blocks of={outlined(low([...BODY, ...(arms ?? [])]))} />
                    {turns ? <><g className={`fin-${turns.name}-1`}><Blocks of={outlined(turns.first)} /></g><g className={`fin-${turns.name}-2`}><Blocks of={outlined(turns.second)} /></g></> : null}
                </g>
            </g> : null}
            <g className="fin-figure">
                {walks ? STEP.map((foot, i) => <g key={i} className={`fin-step-${i + 1}`}><Blocks of={foot} /></g>) : sits ? null : <Blocks of={feet} />}
                <g className="fin-body">
                    <Blocks of={[...low([...BODY, ...mouth, ...(arms ?? [])]), ...(sits ? feet : [])]} />
                    {turns ? <><g className={`fin-${turns.name}-1`}><Blocks of={turns.first} /></g><g className={`fin-${turns.name}-2`}><Blocks of={turns.second} /></g></> : null}
                    <g transform={aside || faces ? 'translate(1 0)' : undefined}>
                        {blinks ? <><g className="fin-eyes-1"><Blocks of={low(eyes)} /></g><g className="fin-eyes-2"><Blocks of={low(BLINK)} /></g></> : <Blocks of={low(eyes)} />}
                    </g>
                </g>
            </g>
        </g></g>
        {above?.map((sign, i) => <g key={i} className={sign.name}><Blocks of={sign.blocks} /></g>)}
    </svg>;
}

/** What Fin hangs on when the way is long: a sheet of paper on the way down, a balloon on the way up. In blocks, 18 wide. */
const HELD = {
    paper: rows(['.....DDDDDDDD.....', '..DDDSSSSSSSSDDD..', '.DSSSSZZZZZZSSSSD.', 'DSSSSSSSSSSSSSSSSD', 'DSSDDSSSDDSSSDDSSD', 'DDD..DDD..DDD..DDD', '..D............D..', '...D..........D...', '....D........D....', '.....D......D.....', '......D....D......'], 0, 0),
    balloon: rows(['.......PPPP.......', '.....PPPPPPPP.....', '....PWPPPPPPPP....', '....PWPPPPPPPP....', '....PPPPPPPPPP....', '....PPPPPPPPPP....', '.....PPPPPPPP.....', '......PPPPPP......', '........PP........', '........D.........', '.........D........', '........D.........', '.........D........'], 0, 0),
} as const;
export const Held = ({ what, className = '' }: { what: keyof typeof HELD; className?: string }) => <svg aria-hidden="true" focusable="false" viewBox="0 0 18 13" width="54" height="39" shapeRendering="crispEdges" className={className}><Blocks of={[...HELD[what]]} /></svg>;
/** Two little heaps that fly apart where its feet touch the card. */
export const Dust = () => <span aria-hidden="true" className="fin-dust">{[-1, 1].map(side => <svg key={side} viewBox="0 0 5 3" width="15" height="9" shapeRendering="crispEdges" style={{ '--side': side } as CSSProperties}><Blocks of={(side < 0 ? [[0, 2], [2, 1], [3, 2], [4, 0]] : [[4, 2], [2, 1], [1, 2], [0, 0]]).map(([x, y]): Block => [x, y, 'Z'])} /></svg>)}</span>;

/** Whether to draw the character at all: a person may choose a plain, text-only assistant. */
export const AssistantLook = createContext<{ character: boolean; hop: boolean }>({ character: true, hop: false });

/** The assistant as the person chose to see it: the mascot in its mood, or a plain chat icon. Decorative. */
export function AssistantFace({ size = 40, mood = 'idle', walks = false, faces = 0, onBand = false, className = '' }: { size?: number; mood?: FinMood; walks?: boolean; faces?: -1 | 0 | 1; onBand?: boolean; className?: string }) {
    const { character, hop } = useContext(AssistantLook);
    if (character) return <FinMascot size={size} mood={mood} hop={hop} walks={walks} faces={faces} onBand={onBand} className={className} />;
    return <span aria-hidden="true" data-mood={mood} className={`grid shrink-0 place-items-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)] ${className}`} style={{ width: size, height: size }}>
        <MessageSquareText size={Math.round(size * 0.5)} strokeWidth={1.75} />
    </span>;
}
