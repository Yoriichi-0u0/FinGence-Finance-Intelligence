'use client';
import { useEffect, useRef, useState } from 'react';
import { BookOpen, ChartColumn, Check, MessageCircleQuestion } from 'lucide-react';
import { FinMascot, type FinMood } from '@/components/fin/mascot';

type Paper = { label: string; figures: number };
/** One paper's trip: it drifts in and Fin eats it, the AI reads it, code checks it, and it lands in the books. */
type Step = 'arrive' | 'read' | 'check' | 'land' | 'still';
const CAPTION: Record<Step, string> = { arrive: '', read: 'AI reads the layout', check: 'Code checks the figures', land: 'On to books, reports and questions', still: 'Code checks every figure' };
/** Fin thinks while the AI reads and code checks, and is pleased only once code has checked the figures. */
const MOOD: Record<Step, FinMood> = { arrive: 'idle', read: 'thinking', check: 'thinking', land: 'happy', still: 'happy' };
/** Fin's size: 18 blocks of 6 pixels, so every block is whole. Its mouth sits at the middle, two thirds down. */
const FIN = 108, MOUTH = { x: 54, y: 75 }, PAPER = { w: 120, h: 76 };
/** Where the paper's figures go, and where each rests in the still frame, from Fin's top left corner. */
const OUT = [
    { Icon: BookOpen, label: 'Books', at: [-104, -22] },
    { Icon: ChartColumn, label: 'Reports', at: [-14, -58] },
    { Icon: MessageCircleQuestion, label: 'Questions', at: [86, -22] },
] as const;

/**
 * Fin eating papers, behind the sign-in panel's words. The first drawing is the still frame everyone gets; on a wide screen
 * that allows motion the browser's own animations take over, one paper at a time. Moving the pointer makes Fin lean
 * towards it, and a click feeds it the next paper from there. Rests while the tab is hidden; stops when the page goes.
 */
export function FinFlow({ papers }: { papers: Paper[] }) {
    const root = useRef<HTMLDivElement>(null), anchor = useRef<HTMLDivElement>(null), fin = useRef<HTMLDivElement>(null);
    const sheet = useRef<HTMLDivElement>(null), badge = useRef<HTMLDivElement>(null), outs = useRef<(HTMLDivElement | null)[]>([]);
    const [step, setStep] = useState<Step>('still');
    const [which, setWhich] = useState(0);
    const paper = papers[which % papers.length];

    useEffect(() => {
        const box = root.current, panel = box?.parentElement?.parentElement;
        if (!box || !panel) return;
        const wide = matchMedia('(min-width: 1024px)'), moving = matchMedia('(prefers-reduced-motion: no-preference)');
        const running = new Set<Animation>();
        let turn = 0, phase: Step = 'still', wake: (() => void) | null = null, shown: (() => void) | null = null, from: { x: number; y: number } | null = null;

        const play = (el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions) => {
            if (!el) return Promise.resolve();
            const a = el.animate(frames, { fill: 'forwards', ...options });
            running.add(a);
            return a.finished.then(() => undefined, () => undefined);
        };
        const nap = (ms: number) => new Promise<void>(done => { const t = setTimeout(done, ms); wake = () => { clearTimeout(t); done(); }; });
        const visible = () => new Promise<void>(done => { if (document.visibilityState === 'visible') done(); else shown = done; });
        const go = (s: Step) => { phase = s; setStep(s); };

        async function trip(n: number, mine: number) {
            running.forEach(a => a.cancel()); running.clear();
            const live = () => mine === turn;
            const ax = anchor.current!.offsetLeft, ay = anchor.current!.offsetTop;
            const end = { x: ax + MOUTH.x - PAPER.w / 2, y: ay + MOUTH.y - PAPER.h / 2 };
            const start = from ?? { x: -PAPER.w - 20, y: box!.clientHeight * (0.3 + Math.random() * 0.45) };
            const quick = !!from; from = null;
            setWhich(n); go('arrive');
            const at = (x: number, y: number, tilt = 0, size = 1) => `translate(${x}px, ${y}px) rotate(${tilt}deg) scale(${size})`;
            await play(sheet.current, [
                { transform: at(start.x, start.y, -10), opacity: 0 },
                { transform: at(start.x + 70, start.y - 24, -6), opacity: 0.92, offset: 0.2 },
                { transform: at((start.x + end.x) / 2, (start.y + end.y) / 2 + 36, 5), opacity: 0.92, offset: 0.62 },
                { transform: at(end.x, end.y), opacity: 0.92 },
            ], { duration: quick ? 1300 : 3800, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' });
            if (!live()) return;
            // A chomp: Fin lunges and the paper goes into its mouth.
            void play(fin.current, [{ transform: 'none' }, { transform: 'translate(-10px, 4px)', offset: 0.4 }, { transform: 'none' }], { duration: 380, fill: 'none' });
            await play(sheet.current, [{ transform: at(end.x, end.y), opacity: 0.92 }, { transform: at(end.x, end.y, 0, 0.06), opacity: 0 }], { duration: 360, easing: 'ease-in' });
            if (!live()) return;
            go('read'); await nap(1600); if (!live()) return;
            go('check');
            await play(badge.current, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
            await nap(1100); if (!live()) return;
            go('land');
            await Promise.all(OUT.map(({ at: [x, y] }, k) => play(outs.current[k], [
                { transform: `translate(${MOUTH.x - 44}px, ${MOUTH.y - 13}px) scale(0.4)`, opacity: 0, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
                { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1, offset: 0.3 },
                { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1, offset: 0.72, easing: 'ease-in' },
                { transform: `translate(${x + 8}px, ${y - 56}px) scale(1)`, opacity: 0 },
            ], { duration: 2800, delay: k * 160 })));
            void play(badge.current, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
            if (!live()) return;
            go('arrive'); await nap(900);
        }
        async function loop(mine: number) {
            for (let n = 0; mine === turn; n++) {
                await visible();
                if (mine !== turn) return;
                await trip(n, mine);
            }
        }
        const stop = () => {
            turn++; wake?.(); shown?.(); running.forEach(a => a.cancel()); running.clear();
            if (fin.current) fin.current.style.translate = '';
            phase = 'still'; setStep('still');
        };
        // Does a box touch any line of text in the words? Text lines only: the blocks around them are wider than the text.
        const over = (words: HTMLElement, box: DOMRect) => {
            const lines = document.createTreeWalker(words, NodeFilter.SHOW_TEXT), range = document.createRange();
            for (let node = lines.nextNode(); node; node = lines.nextNode()) {
                range.selectNodeContents(node);
                for (const r of range.getClientRects()) if (r.width && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) return true;
            }
            return false;
        };
        // Fin swims in the open water above the words when there is room, and beside them when there is not. Only
        // where Fin really lies over a line of the words does it go quieter, so the words lead.
        const place = () => {
            const words = panel.children[2] as HTMLElement | undefined, logo = panel.children[1] as HTMLElement | undefined;
            if (!anchor.current || !words || !logo) return;
            const top = logo.offsetTop + logo.offsetHeight, room = words.offsetTop - top;
            const open = room >= FIN + 150;
            anchor.current.style.top = open ? `${top + room / 2 - FIN / 2 + 20}px` : '';
            anchor.current.classList.toggle('paper-flow-behind', over(words, anchor.current.getBoundingClientRect()));
        };
        const sync = () => {
            const allowed = wide.matches && moving.matches;
            if (allowed && phase === 'still') void loop(++turn);
            else if (!allowed && phase !== 'still') stop();
        };

        const lean = (e: PointerEvent) => {
            if (phase === 'still' || !fin.current || !anchor.current) return;
            const r = anchor.current.getBoundingClientRect(), dx = e.clientX - (r.left + FIN / 2), dy = e.clientY - (r.top + FIN / 2);
            const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
            fin.current.style.translate = `${clamp(dx * 0.05, 14)}px ${clamp(dy * 0.05, 10)}px`;
        };
        // A click feeds Fin: a paper already on its way hurries, and between papers the next one starts where you clicked.
        const feed = (e: PointerEvent) => {
            if (phase === 'arrive' && running.size && [...running].some(a => a.playState === 'running')) { running.forEach(a => a.updatePlaybackRate(3)); return; }
            if (phase !== 'arrive') return;
            const r = box.getBoundingClientRect();
            from = { x: e.clientX - r.left - PAPER.w / 2, y: e.clientY - r.top - PAPER.h / 2 };
            wake?.();
        };
        const onVisible = () => { if (document.visibilityState === 'visible') shown?.(); };

        place(); sync();
        void document.fonts.ready.then(place); // lines move once the web font arrives
        const resized = new ResizeObserver(place); resized.observe(panel);
        wide.addEventListener('change', sync); moving.addEventListener('change', sync);
        panel.addEventListener('pointermove', lean); panel.addEventListener('pointerdown', feed);
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            turn++; wake?.(); shown?.(); running.forEach(a => a.cancel()); resized.disconnect();
            wide.removeEventListener('change', sync); moving.removeEventListener('change', sync);
            panel.removeEventListener('pointermove', lean); panel.removeEventListener('pointerdown', feed);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, []);

    return <div ref={root} data-step={step} className="absolute inset-0">
        <div ref={sheet} className="paper-flow-paper">
            <span className="paper-flow-title">{paper.label}</span>
            <span className="paper-flow-lines"><i /><i /><i /></span>
        </div>
        <div ref={anchor} className="paper-flow-anchor">
            <div ref={fin} className="paper-flow-fin"><FinMascot size={FIN} mood={MOOD[step]} /></div>
            <div className="paper-flow-caption">{CAPTION[step]}</div>
            <div ref={badge} className="paper-flow-badge"><Check size={12} strokeWidth={3} className="shrink-0" />{paper.figures} figures checked</div>
            {OUT.map(({ Icon, label, at: [x, y] }, k) => <div key={label} ref={el => { outs.current[k] = el; }} className="paper-flow-out" style={{ transform: `translate(${x}px, ${y}px)` }}>
                <Icon size={13} strokeWidth={2.25} className="shrink-0" />{label}
            </div>)}
        </div>
    </div>;
}
