// Shows FinGence's notifications and opens the page they are about. It keeps nothing and answers no request, so every page is always the
// newest one. It runs only on a device where someone turned notifications on (lib/notify/device.ts).
const PAGE = /^\/(?!\/)[\w\-/?=&#]*$/;

self.addEventListener('push', event => {
    // A phone takes the permission away from an app that receives a message and shows nothing, so an unreadable one still says something.
    let said = {};
    try { said = event.data.json() ?? {}; } catch { /* the words below */ }
    event.waitUntil(self.registration.showNotification(typeof said.title === 'string' ? said.title : 'FinGence', {
        body: typeof said.body === 'string' ? said.body : 'Something needs you.',
        icon: '/branding/app-192.png', badge: '/branding/notice-badge-96.png',
        // One at a time: a new one takes the place of the last, and sounds again.
        tag: 'fingence', renotify: true,
        data: { url: typeof said.url === 'string' && PAGE.test(said.url) ? said.url : '/' },
    }));
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    const url = new URL(event.notification.data?.url ?? '/', self.location.origin);
    event.waitUntil((async () => {
        const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        // A window that is there already is only brought to the front. Any other keeps what someone is doing in it.
        const there = open.find(c => new URL(c.url).pathname === url.pathname);
        if (there) { await there.focus(); return; }
        await self.clients.openWindow(url.href);
    })());
});
