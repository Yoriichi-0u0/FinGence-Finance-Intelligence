import { DemoGate } from "@/components/demo/gate";


/** Today: the verified results of the current run, or where to start when there is none. */
export default function Page() {
  return <DemoGate view="today" />;
}
