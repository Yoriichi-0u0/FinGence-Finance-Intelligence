/**
 * What the Help page says, in one place. The privacy rows state what the code and the SQL really do:
 * tests/help/help.test.ts fails when the two stop agreeing, so a change to what is stored changes these words too.
 */
export const MEANINGS: { term: string; meaning: string; todo: string; href: string; page: string }[] = [
    { term: 'Set aside', href: '/data', page: 'Documents', meaning: 'FinGence could not check a whole document, so it gives no figures from it instead of guessing.',
        todo: 'Open Documents and read the reason beside the document. Correct the file or export it again, then process it once more.' },
    { term: 'Held back', href: '/data#held-back', page: 'Documents', meaning: 'One row of a CSV or Excel file could not be read. The rest was processed, and that row is in no total.',
        todo: 'Documents lists the row with its line and the reason. Correct that line in your file, then process it again.' },
    { term: 'Needs you', href: '/', page: 'Today', meaning: 'A record looks unusual, has no explanation, or is missing from your books. It is a reason to look, never a finding of fraud.',
        todo: 'Compare it with the original papers and correct your books if they are wrong. Then upload the new ledger on Documents.' },
    { term: 'Prepared entry', href: '/reconciliation', page: 'Reconciliation', meaning: 'An entry that would make your books agree with the bank. FinGence prepares it and never posts it anywhere.',
        todo: 'Check it, then enter it in your accounting system yourself.' },
];

const ORGANIZATION = 'Everyone signed in to your organization. Only you, or an Admin, can delete it.';
/** What is kept for a person who signs in: what, where, for how long, and who can see it in FinGence. */
export const STORED: { what: string; where: string; kept: string; who: string }[] = [
    { what: 'The documents you process', where: 'Private file storage (Supabase, Singapore), one copy of each', who: ORGANIZATION,
        kept: 'Until you or an Admin delete every saved run that uses them. When storage is full, new documents are not kept.' },
    { what: 'The saved run: business, period, confidence, a summary of the report, and what was read from the documents', where: 'FinGence database (Supabase, Singapore)', who: ORGANIZATION,
        kept: 'Until you or an Admin delete the run in History.' },
    { what: 'The verified records and results: dates, amounts, references, descriptions and payees, with each file name and its checks', where: 'FinGence database (Supabase, Singapore)', who: 'No page shows these records to other people. Admins and Superadmins see each file name, its checks and how many records it had.',
        kept: 'They stay after you delete the run. There is no automatic deletion yet, so ask the FinGence team to remove them.' },
    { what: 'Matching suggestions, where they are on: the references of two records and why they may belong together', where: 'FinGence database (Supabase, Singapore)', who: 'Only you.',
        kept: 'They stay after you delete the run. There is no automatic deletion yet.' },
    { what: 'A copy of your documents and results, and your chat with the assistant', where: 'This browser tab only', who: 'Anyone using this tab.',
        kept: 'Until you sign out or close the tab. Clear results removes the documents and results sooner, but not the chat.' },
    { what: 'Who is looking into an open item, or finished it, with the note they wrote, and what the assistant found in a run', where: 'FinGence database (Supabase, Singapore)', who: 'Everyone signed in to your organization.',
        kept: 'Until the last saved run of the same documents is deleted.' },
    { what: 'Comments on a payment: the words, who wrote them and when, and the payment they are about', where: 'FinGence database (Supabase, Singapore)', who: 'Everyone signed in to your organization.',
        kept: 'Until the person who wrote it, or an Admin, removes it. A comment stays when the run it was written in is deleted, because it belongs to the payment. The colleagues marked “made up” belong to the made-up company in the inbox: their words are worked out from the date and never saved.' },
    { what: 'What your team told the assistant: the goal, what to watch for, and the answers to its questions, with who said it and when', where: 'FinGence database (Supabase, Singapore)', who: 'Everyone signed in to your organization.',
        kept: 'Until the person who said it, or an Admin, removes it. The question of a removed answer stays, so that it is not asked again.' },
    { what: 'What the assistant said each morning about the papers in the inbox, also what it found because your team asked to be told, whether that was settled or not useful, and who turned the inbox on or asked it to look', where: 'FinGence database (Supabase, Singapore)', who: 'Everyone signed in to your organization.',
        kept: 'There is no automatic deletion yet. When a sentence your team told the assistant is removed, it goes from here too, and only what was found stays. The papers are of a made-up company. When something was new, they are kept as a saved run, which only an Admin can delete.' },
    { what: 'Each device you turned notifications on for: the address its browser gave FinGence and the two keys that seal a message to it', where: 'FinGence database (Supabase, Singapore)', who: 'No page shows it. You see on how many of your devices they are on.',
        kept: 'Until you turn notifications off there. After you sign out, your access ends or you have not used FinGence there for 30 days, nothing is sent to it, and the next daily call on a working day deletes it. A notification travels sealed through the company behind the browser (Apple, Google, Mozilla or Microsoft), which sees that one was sent and when, and not what it says.' },
    { what: 'Your account: email, role, sign-ins and the changes you make to people, runs and settings. Your password, and a reset code made for you, are stored only in a form that cannot be read back.', where: 'FinGence database (Supabase, Singapore)', who: 'Your teammates see your email beside the runs you processed and the items you took. Admins and Superadmins also see who has access and who is signed in. Superadmins also see the history of changes.',
        kept: 'There is no automatic deletion yet.' },
    { what: 'Your assistant settings', where: 'FinGence database (Supabase, Singapore)', who: 'Only you.', kept: 'Until you change them. There is no automatic deletion yet.' },
    { what: 'Answers given on the Testing checklist in November 2026', where: 'FinGence database (Supabase, Singapore)', who: 'Only the FinGence team. The checklist itself is gone.', kept: 'Until the FinGence team deletes them. There is no automatic deletion yet.' },
    { what: 'A code made from your network address, used to limit how often FinGence can be used. The address itself is not kept.', where: 'FinGence database (Supabase, Singapore) and a usage counter (Upstash)', who: 'No page shows it.',
        kept: 'In the counter for about a day. With a run processed on the server there is no automatic deletion yet.' },
    { what: 'A record of each AI call: feature, model, time, cost, outcome, the run it was about, who it was for and whether someone clicked for it, never the question, the answer or an amount', where: 'FinGence database (Supabase, Singapore)', who: 'Everyone signed in to your organization sees what the assistant did, with its time and cost. That you asked it a question is only for you, Admins and Superadmins. The single calls are on the Technical log, for Admins and Superadmins.',
        kept: 'For 90 days. Older ones are removed when the next AI call is made.' },
];

/** What leaves FinGence for an AI provider, by feature. A feature that is off sends nothing. */
export const AI_SHARING: { feature: string; sent: string; to: string }[] = [
    { feature: 'Reading an unfamiliar layout', to: 'Groq', sent: 'The file name, up to 25 lines of the document, and each heading with up to five examples from each column. A second try also says which check failed. A short document can be sent whole. A document in a layout FinGence knows sends nothing.' },
    { feature: 'Questions to your assistant', to: 'Anthropic, Groq, or Qwen4 inside SAIC, by the AI model you choose', sent: 'Your question and recent messages, the business, the names and months of the period, and the checked figures or records needed to answer. Claude can also look at the other periods your team has saved, and at what your team told Fin or wrote beside a payment, with the name of who said it.' },
    { feature: 'Your assistant\'s own review of a run, where it is on', to: 'Anthropic, or Qwen4 inside SAIC when you chose it', sent: 'The same as for a question, without you asking one. It starts by itself after a run you process, unless your team paused that: the business, the names and months of the period, and the checked figures and records it looks up.' },
    { feature: 'The month-end check, where it is on', to: 'Anthropic, or Qwen4 inside SAIC when you chose it', sent: 'The same as for a question, about the open items of the run, without you asking one. It starts by itself after a run you process, with up to five open items, unless your team paused that. The rest, and a run opened from History, wait until someone presses the button.' },
    { feature: 'The morning check of the inbox, where it is on', to: 'Anthropic', sent: 'The same as for the month-end check, about at most three new open items in the papers of a made-up company, without you asking. It starts by itself every morning, unless your team paused that. A morning without anything new sends nothing.' },
    { feature: 'The AI report', to: 'Anthropic, Groq, or Qwen4 inside SAIC, by the AI model you choose', sent: 'The business, the period, and the checked figures and names each section is about. Claude looks up for itself which checked figures and records it needs, and what your team wrote about a payee, with the name of who said it.' },
    { feature: 'Matching suggestions, where they are on', to: 'Groq', sent: 'The date, amount and reference of the bank and ledger records that may belong together. This starts by itself after a run is processed on the server, unless your team paused what the assistant does by itself.' },
];

/** What FinGence does not do, or does only partly, in words for the person using it. */
export const KNOWN_LIMITATIONS: [string, string][] = [
    ['Cash records only.', 'FinGence works from bank statements and the cash ledger. It does not produce profit, revenue, tax or balance-sheet figures, and says so when asked.'],
    ['One business and one currency per run.', 'Amounts stay in the documents’ own currency; nothing is converted.'],
    ['Correcting entries are prepared, not posted.', 'FinGence never writes to an accounting system.'],
    ['Your assistant changes nothing.', 'It finds, asks and explains. It closes no open item, changes no figure, posts nothing and says nothing twice on its own. FinGence works out and checks every figure it shows.'],
    ['The cash plan is not a promise.', 'It is built from past months, category by category. With less than a year of history, next month is a plain average.'],
    ['AI may hold back a paragraph.', 'When AI-written text fails a check, FinGence shows its own summary instead. The figures are the same either way.'],
    ['AI speed and daily limits.', 'The AI runs on a free service tier. A busy minute can make the AI report pause and retry, and each network address has a daily allowance of AI requests, shared by everyone in the same office.'],
    ['Unfamiliar layouts.', 'A document in a layout FinGence has not seen is read with AI help and then checked; if the checks fail, it is set aside with a reason rather than guessed.'],
    ['Codes are passed on by hand.', 'FinGence does not send emails. An Admin gives each new user their invitation code, and anyone who forgot their password a reset code.'],
];
