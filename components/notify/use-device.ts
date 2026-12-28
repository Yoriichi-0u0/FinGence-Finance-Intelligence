'use client';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useWorkspace } from '@/components/workspace/context';
import { deviceNow, sendTest, turnOff, turnOn, type Here, type Trouble } from '@/lib/notify/device';

/** One answer for the whole tab: what this device is, asked once for each sign-in. `undefined`: not known yet; `null`: could not be asked. */
let now: Here | null | undefined, whose: string | null = null;
const listeners = new Set<() => void>();
const put = (next: Here | null | undefined) => { now = next; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
async function read(email: string) { const seen = await deviceNow().catch(() => null); if (whose === email) put(seen); }

const WORDS: Record<Trouble, string> = {
    SAID_NO: 'This browser blocks notifications from FinGence now.', NOT_NOW: 'Nothing changed: the browser’s question was closed.',
    UNREACHED: 'This browser could not reach its notification service. An office network may block it: try another network or another device.',
    UNKNOWN: 'FinGence does not know this browser’s notification service. Chrome, Edge, Firefox and Safari work.',
    TOO_SOON: 'Wait ten seconds, then send another.', FAILED: 'It did not work. Try again in a moment.',
};
export type Doing = 'ON' | 'OFF' | 'TEST';
export function useDevice() {
    const { loading, session } = useWorkspace(), email = !loading && session ? session.email : null, here = useSyncExternalStore(subscribe, () => now, () => undefined);
    const [busy, setBusy] = useState<Doing | null>(null), [problem, setProblem] = useState<string | null>(null), [sent, setSent] = useState(false);
    useEffect(() => { if (!email || whose === email) return; whose = email; put(undefined); void read(email); }, [email]);
    const act = useCallback(async (what: Doing) => {
        setBusy(what); setProblem(null); setSent(false);
        const r = await (what === 'ON' ? turnOn() : what === 'OFF' ? turnOff() : sendTest()).catch((): Trouble => 'FAILED');
        if (typeof r === 'object') put(r);
        else if (r === 'SENT') setSent(true);
        else { setProblem(WORDS[r]); if (whose && r !== 'TOO_SOON') await read(whose); }
        setBusy(null);
    }, []);
    return { here: email ? here : undefined, busy, problem, sent, act, again: useCallback(() => { if (whose) void read(whose); }, []) };
}
