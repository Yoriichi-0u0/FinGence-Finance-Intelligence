import { createTimeline } from 'animejs/timeline';
import { gladly, REST, type Pose, type Score } from '@/lib/fin/moves';

/**
 * Plays what lib/fin/moves.ts wrote down, with Anime.js. This file is the only one that knows the library, and it is asked for only when Fin moves
 * for the first time (`import()` in round.tsx): the first page never loads it, and neither does anybody who wants no motion.
 */
export type Playing = { stop: () => void };
export function play(score: Score, draw: (pose: Pose) => void, on: { steps?: (now: boolean) => void; says?: () => void; ends?: () => void } = {}): Playing {
    const pose: Pose = { ...score.start }, line = createTimeline({ onUpdate: () => draw(pose), onComplete: () => { draw(pose); on.ends?.(); } });
    for (const t of score.tracks) line.add(pose, { [t.key]: t.to, duration: t.ms, ease: t.ease }, t.at);
    if (score.steps) line.call(() => on.steps?.(true), score.steps[0]).call(() => on.steps?.(false), score.steps[1]);
    if (score.says) line.call(() => on.says?.(), score.says);
    draw(pose);
    return { stop: () => { line.pause(); line.cancel(); } };
}

export const bodyOf = (p: Pose) => `translateY(-27px) rotate(${p.tilt}deg) translateY(27px) scale(${p.wide}, ${p.tall})`;

/** Fin's picture stays for a moment where Fin was, so nobody waits: it runs off the side while the next page opens (`toward`), or jumps up and is gone. */
export function leaves(el: Element, toward: 1 | -1 | null): number {
    const at = el.getBoundingClientRect(), picture = el.cloneNode(true) as HTMLElement, frame = document.createElement('div'), body = picture.querySelector<HTMLElement>('[data-fin-body]');
    picture.removeAttribute('data-fin-here'); frame.inert = true; frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;inset:0;overflow:clip;pointer-events:none;z-index:40'; picture.style.cssText = `position:absolute;left:${at.left}px;top:${at.top}px;transform:none`;
    frame.append(picture); document.body.append(frame);
    const ms = toward ? 380 : 260, far = toward === 1 ? window.innerWidth - at.left + 20 : at.right + 20, p = { on: 0, up: 0, tilt: 0, size: 1 };
    const line = createTimeline({ onUpdate: () => { picture.style.transform = `translate(${(toward ?? 0) * far * p.on}px, ${-p.up}px)`; if (body) body.style.transform = `rotate(${p.tilt}deg) scale(${p.size})`; }, onComplete: () => frame.remove() });
    if (toward) line.add(p, { on: 1, duration: ms, ease: 'inQuad' }, 0).add(p, { tilt: 12 * toward, duration: 140, ease: 'outQuad' }, 0);
    else line.add(p, { up: 34, duration: ms, ease: 'outQuad' }, 0).add(p, { size: 0, duration: 170, ease: 'inQuad' }, ms - 170);
    // Never left behind, also when the tab was put away in the middle of it.
    setTimeout(() => frame.remove(), 1500);
    return ms;
}
export { gladly, REST };
