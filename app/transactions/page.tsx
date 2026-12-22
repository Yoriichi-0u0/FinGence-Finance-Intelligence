import {headers} from 'next/headers';
import {notFound} from 'next/navigation';
import {pocLocalEnabled,pocRequestAllowed} from '@/lib/server/poc-reconciliation/runtime';
import PocInsightsWorkspace from '@/components/poc-insights/workspace';
import {m3LocalEnabled,m3RequestAllowed} from '@/lib/server/financial-m3/runtime';
import {m5LocalEnabled} from '@/lib/server/tenant-admin-m5/flags';
import FinancialWorkspace from '@/components/financial-m3/workspace';
import { DemoGate } from '@/components/demo/gate';
import { placeViewport } from '@/lib/places/viewport';

export const viewport = placeViewport('books');
export default async function Page(){
 if(pocLocalEnabled()){const h=await headers();let request:Request;try{request=new Request(`http://${h.get('host')??'invalid'}/transactions`,{headers:h});}catch{notFound();}if(!pocRequestAllowed(request))notFound();return <PocInsightsWorkspace view="transactions"/>;}
 if(m3LocalEnabled()){const h=await headers();let request:Request;try{request=new Request(`http://${h.get('host')??'invalid'}/transactions`,{headers:h});}catch{return <DemoGate view="transactions" />;}if(m3RequestAllowed(request))return <FinancialWorkspace view="transactions" administration={m5LocalEnabled()}/>;}
 return <DemoGate view="transactions" />;
}
