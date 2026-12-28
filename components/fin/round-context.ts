'use client';
import { createContext, useContext } from 'react';
import type { Stop } from '@/lib/fin/round';

/** The round Fin leads someone on (components/fin/round.tsx). By itself, so that Fin's own button can know that Fin is out. */
export type Round = {
    stops: Stop[]; /** Where Fin stands, or null while there is no round. */ now: Stop | null;
    /** The stop is settled, taken or put away since Fin came to it. */ over: boolean;
    next: Stop | null; /** Which of the stops this is, from 0. */ count: number;
    start: () => void; goOn: () => void; end: () => void;
};
export const RoundContext = createContext<Round | null>(null);
export const useRound = () => useContext(RoundContext);
