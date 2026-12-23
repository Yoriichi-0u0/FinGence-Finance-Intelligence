import { config } from 'zod';

// Runs in the browser before the app starts. Zod checks once whether `eval` is allowed so it can compile faster
// validators; the Content Security Policy refuses it and reports a violation on every page, even though Zod catches
// the refusal. Jitless mode skips that check and validates exactly the same way.
config({ jitless: true });
