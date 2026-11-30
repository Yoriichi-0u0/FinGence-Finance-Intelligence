import { permanentRedirect } from 'next/navigation';

export const metadata = { title: 'AI report' };

/** The AI report now lives beside the verified report in one Reports workspace. */
export default function Page() {
    permanentRedirect('/reports?view=ai');
}
