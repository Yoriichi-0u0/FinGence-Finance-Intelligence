import type { Viewport } from 'next';

/** Signing in and joining open on a dark panel, so a phone's status bar is dark there too. */
export const authViewport: Viewport = {
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#1b1b21' },
        { media: '(prefers-color-scheme: dark)', color: '#0e0e13' },
    ],
};
