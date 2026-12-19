import type { Instrumentation } from 'next';

/** Next.js calls this for every request that failed on the server. It is counted, so the scheduled live check can say so (lib/server/health.ts). */
export const onRequestError: Instrumentation.onRequestError = async () => {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return;
    const { countServerError } = await import('./lib/server/health');
    await countServerError();
};
