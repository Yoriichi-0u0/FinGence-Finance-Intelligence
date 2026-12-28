'use client';
import { useSyncExternalStore } from 'react';
import { isApp, isApplePhone } from '@/lib/notify/device';

/** On the home screen of an iPhone or iPad `window.print()` does nothing at all, and says nothing. In Safari it opens the print sheet. */
export const canPrint = () => !(isApplePhone(navigator) && isApp());
const never = () => () => undefined;
export const useCanPrint = () => useSyncExternalStore(never, canPrint, () => true);
