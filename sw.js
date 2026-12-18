/* =====================================================================
   Avisos do painel (service worker)
   O navegador guarda este arquivo e o acorda quando o servidor de
   pagamentos manda um aviso, mesmo com o painel fechado. Ele só mostra
   a notificação e, no toque, abre o painel. Não guarda páginas nem dados.
   ===================================================================== */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (err) { m = { corpo: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.titulo || 'Pousada Praia Mar', {
    body: m.corpo || 'Novidade nas reservas.',
    icon: 'img/icone-192.png?v=20261218',
    tag: m.tag || undefined,
    renotify: !!m.tag,
    data: { url: m.url || 'painel.html' },
  }));
});

// Toque no aviso: usa uma aba do painel já aberta ou abre uma nova
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const alvo = new URL(e.notification.data?.url || 'painel.html', self.registration.scope).href;
  e.waitUntil((async () => {
    const abas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aba = abas.find(c => new URL(c.url).pathname.endsWith('/painel.html'));
    if (aba) { await aba.focus(); return aba.navigate(alvo).catch(() => {}); }
    return self.clients.openWindow(alvo);
  })());
});
