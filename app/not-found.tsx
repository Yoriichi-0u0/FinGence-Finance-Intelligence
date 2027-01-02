import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { nextButton } from '@/components/demo/shared';
import { PageHeader } from '@/components/ui';

/** An address that leads nowhere. The framework's own page follows the device and not FinGence's theme, so in the dark its words could not be seen. */
export default function NotFound() {
    return <PageHeader title="No such page" description="Check the address, or start again from Today." actions={<Link href="/" className={nextButton}>Today<ArrowRight aria-hidden="true" size={18} /></Link>} />;
}
