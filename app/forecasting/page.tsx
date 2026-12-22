import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { pocLocalEnabled, pocRequestAllowed } from '@/lib/server/poc-reconciliation/runtime';
import ForecastWorkspace from '@/components/poc-forecast/workspace';
import { DemoGate } from '@/components/demo/gate';
import { placeViewport } from '@/lib/places/viewport';

export const viewport = placeViewport('outlook');
/** Combined local PoC stack: source-derived, backtested cash baseline. */
export default async function Page() {
    if (pocLocalEnabled()) {
        const h = await headers();
        let request: Request;
        try { request = new Request(`http://${h.get('host') ?? 'invalid'}/forecasting`, { headers: h }); } catch { notFound(); }
        if (!pocRequestAllowed(request)) notFound();
        return <ForecastWorkspace />;
    }
    return <DemoGate view="forecasting" />;
}
