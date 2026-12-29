import { COMPANY } from '@/lib/inbox/company';

/** Who and when, said once and honestly. `ahead`: some of the days have not come yet. */
export const madeUpWords = (ahead: boolean) => `${COMPANY.name.replace(/ \(.*/, '')} is made up, and its days go on by themselves${ahead ? ', so some of these days are still to come' : ''}.`;
