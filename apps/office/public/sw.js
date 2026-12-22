/* global self, URL */
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

// Only a fixed generic message is permitted on the lock screen. The server-side
// inbox is the only place that resolves private content and checks access.
self.addEventListener('push', (event) => {
  let message
  try { message=event.data?.json() } catch { return }
  if (typeof message?.id!=='string'||!/^[a-f0-9]{32}$/.test(message.id)) return
  event.waitUntil(self.registration.showNotification('AYN Office', {
    body:'Buka AYN Office untuk melihat pembaruan.',
    tag:'ayn-'+message.id,
  }))
})
self.addEventListener('notificationclick',(event)=>{
  if (!/^ayn-[a-f0-9]{32}$/.test(event.notification.tag)) return
  event.notification.close()
  event.waitUntil(self.clients.openWindow(new URL('/#push='+event.notification.tag.slice(4),self.location.origin).href))
})
