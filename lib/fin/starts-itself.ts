/** What decides whether Fin begins a piece of work over the run on screen without being asked. It costs money, so every one must hold. */
export type Moment = {
    /** This work is turned on here. `allowed`: a signed-in person who may use AI, and nothing is paused. */
    here: boolean; allowed: boolean;
    /** The run is finished, was processed in this tab and not opened from History, and this work was never started for it here. */
    ready: boolean; reopened: boolean; started: boolean;
    /** Whether the model that would work is known, and whether it runs on a machine that others use too: there it waits for a click. */
    modelsKnown: boolean; shared: boolean;
};
export const startsItself = (m: Moment) => m.here && m.allowed && m.ready && !m.reopened && !m.started && m.modelsKnown && !m.shared;
