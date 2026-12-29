/** Where a key belongs to what has the keyboard: a field, a panel, and every control that moves with the arrows itself. */
export const OWN_KEYS = ['input', 'textarea', 'select', '[contenteditable=""]', '[contenteditable="true"]', 'dialog', '[popover]', ...['tablist', 'slider', 'radiogroup', 'menu', 'menubar', 'listbox', 'tree', 'grid', 'spinbutton'].map(r => `[role=${r}]`)].join(',');
/**
 * What a key does while a story is told: a step on, a step back, or nothing. The arrows, and the page keys that a presenter's remote sends. Those also
 * scroll, so they step only once all of the step is in sight that way. Nothing with a modifier, and nothing while somebody writes or a panel has the keyboard.
 */
export function stepKey(e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; defaultPrevented?: boolean }, at: { typing: boolean; /** Whether some of the step is out of sight, above and below. */ above: boolean; below: boolean }): 1 | -1 | 0 {
    if (at.typing || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return 0;
    if (e.key === 'ArrowRight' || (e.key === 'PageDown' && !at.below)) return 1;
    if (e.key === 'ArrowLeft' || (e.key === 'PageUp' && !at.above)) return -1;
    return 0;
}
