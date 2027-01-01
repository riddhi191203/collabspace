// Shows push notifications. It caches nothing: offline support lives in the app itself.
self.addEventListener("push", (event) => {
  const { title, link } = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification(title ?? "CollabSpace", { icon: "/icon-192.png", data: { link } }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.link ?? "/app", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(self.clients.openWindow(url.href));
});
