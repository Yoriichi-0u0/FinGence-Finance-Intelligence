import { DemoGate } from "@/components/demo/gate";
import { placeViewport } from '@/lib/places/viewport';

export const viewport = placeViewport('today');

/** Today: the verified results of the current run, or where to start when there is none. */
export default function Page() {
  return <DemoGate view="today" />;
}
