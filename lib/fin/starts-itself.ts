/** What decides whether Fin begins a piece of work over the run on screen without being asked. It costs money, so every one must hold. */
export type Moment = {
    /** This work is turned on here. `allowed`: a signed-in person who may use AI, and nothing is paused. */
    here: boolean; allowed: boolean;
    /** The run is finished, was processed in this tab and not opened from History, and this work was never started for it here. */
    ready: boolean; reopened: boolean; started: boolean;
    /** Whether the model that would work is known, and whether it runs on a machine that others use too: there it waits for a click. */
    modelsKnown: boolean; shared: boolean;
    /** Someone in the team paused what Fin does by itself. The server holds this too, for a tab that does not know it yet. */
    paused: boolean;
};
export const startsItself = (m: Moment) => m.here && m.allowed && m.ready && !m.reopened && !m.started && m.modelsKnown && !m.shared && !m.paused;
/** Only the pause holds it back. It is then left for a click for good: ending a pause counts from then on, and starts nothing from before. */
export const leftForAClick = (m: Moment) => m.paused && startsItself({ ...m, paused: false });
/** Why an offer waits for a click, in words before the offer itself. `left`: a pause held it back, and may have ended since. */
export const whyItWaits = (name: string, paused: boolean, left: boolean) => paused ? `${name} is paused, so this waits for your click. ` : left ? `${name} was paused when this would have started, so it waits for your click. ` : '';

/**
 * Whether the review of the rest of the period is offered on the page. One offer at a time: the open items come first, so it waits until their
 * check is done, or did not work out. One that would have started by itself, and waits only for a shared machine, is offered all the same.
 */
export const offersReview = (m: { open: number; /** The month-end check is turned on here. */ checkHere: boolean; check: 'IDLE' | 'RUNNING' | 'DONE' | 'ENDED'; waitsForShared: boolean }) =>
    !m.open || !m.checkHere || m.waitsForShared || m.check === 'DONE' || m.check === 'ENDED';
