/** How to scroll something into view: smoothly, unless the person has asked their device for less motion. */
export function scrollBehavior(): ScrollBehavior {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
