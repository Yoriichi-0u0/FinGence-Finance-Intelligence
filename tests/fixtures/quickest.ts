/** The quickest of three runs, in milliseconds: a busy machine slows some of them, slow code slows all. */
export const quickest = (run: () => unknown) => Math.min(...[0, 1, 2].map(() => { const started = performance.now(); run(); return performance.now() - started; }));
