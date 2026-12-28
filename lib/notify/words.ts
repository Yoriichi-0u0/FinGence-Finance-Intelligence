/** What a notification says. A locked screen is read by anyone, so it holds a number of things and nothing else: no amount, no payee, no company. */
export type Notice = { title: string; body: string; url: string };
export const morningNotice = (count: number): Notice => ({ title: count === 1 ? '1 thing needs you' : `${count} things need you`, body: 'From the latest papers. Open FinGence to see them.', url: '/inbox' });
export const TEST_NOTICE: Notice = { title: 'Notifications work', body: 'This is a test. FinGence tells you here when something needs you.', url: '/inbox' };
