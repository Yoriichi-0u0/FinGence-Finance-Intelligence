import {headers} from 'next/headers';
import {m3LocalEnabled,m3RequestAllowed} from '@/lib/server/financial-m3/runtime';
import {m5LocalEnabled} from '@/lib/server/tenant-admin-m5/flags';
import FinancialWorkspace from '@/components/financial-m3/workspace';
import ManagementReportLink from '@/components/poc-anomalies/report-link';
import { DemoGate } from '@/components/demo/gate';
import { placeViewport } from '@/lib/places/viewport';

export const viewport = placeViewport('reports');
export default async function Page(){
 if(m3LocalEnabled()){const h=await headers();let request:Request;try{request=new Request(`http://${h.get('host')??'invalid'}/reports`,{headers:h});}catch{return <DemoGate view="reports" />;}if(m3RequestAllowed(request))return <><FinancialWorkspace view="reports" administration={m5LocalEnabled()}/>{m5LocalEnabled()?<ManagementReportLink/>:null}</>;}
 return <DemoGate view="reports" />;
}
