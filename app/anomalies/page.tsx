import {headers} from 'next/headers';
import {m5LocalEnabled,m5RequestAllowed} from '@/lib/server/tenant-admin-m5/flags';
import AnomalyWorkspace from '@/components/poc-anomalies/workspace';
import { DemoGate } from '@/components/demo/gate';
import { placeViewport } from '@/lib/places/viewport';

export const viewport = placeViewport('outlook');
/** Local M5 stack: real source-derived review candidates. */
export default async function Page(){
 if(m5LocalEnabled()){const h=await headers();let request:Request;try{request=new Request(`http://${h.get('host')??'invalid'}/anomalies`,{headers:h});}catch{return <DemoGate view="anomalies" />;}if(m5RequestAllowed(request))return <AnomalyWorkspace/>;}
 return <DemoGate view="anomalies" />;
}
