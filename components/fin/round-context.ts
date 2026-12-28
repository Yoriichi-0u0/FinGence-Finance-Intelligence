'use client';
import { createContext, useContext } from 'react';
import type { Stop } from '@/lib/fin/guide';

/** The round Fin leads someone on (components/fin/round.tsx). By itself, so that Fin's own button can know that Fin is out. */
export type Round = {
    stops: Stop[]; /** Where Fin stands, or null while there is no round, and the page it stands on. */ now: (Stop & { on: string }) | null;
    /** The stop is settled, done or a teammate's since Fin came to it. */ over: boolean; /** This person took it while Fin stood there. */ taken: boolean;
    next: Stop | null; place: { at: number; of: number };
    start: () => void; goOn: () => void; end: () => void;
};
export const RoundContext = createContext<Round | null>(null);
export const useRound = () => useContext(RoundContext);
