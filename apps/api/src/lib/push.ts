import webpush, { WebPushError } from "web-push";
import { db, log } from "./core";
import { env } from "./env";

export const pushEnabled = () => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

/** The server posts to whatever a browser hands it, so only real push services are accepted. */
const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com", "web.push.apple.com"];
export function isPushEndpoint(value: string) {
  const url = URL.parse(value);
  return (
    !!url &&
    url.protocol === "https:" &&
    !url.port &&
    PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  );
}

/** Best effort: the notification is already stored, so a failed push is logged and dropped. */
export async function sendPush(userId: string, message: { title: string; link: string }) {
  if (!pushEnabled()) return;
  const subscriptions = await db.pushSubscription.findMany({
    where: { userId, session: { expiresAt: { gt: new Date() } } },
  });
  await Promise.all(
    subscriptions.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(message),
          {
            vapidDetails: {
              subject: new URL(env.APP_URL).protocol === "https:" ? env.APP_URL : "mailto:dev@localhost.test",
              publicKey: env.VAPID_PUBLIC_KEY!,
              privateKey: env.VAPID_PRIVATE_KEY!,
            },
            TTL: 24 * 3600,
            timeout: 10_000,
          },
        );
      } catch (e) {
        const status = e instanceof WebPushError ? e.statusCode : 0;
        // Gone: the browser unsubscribed.
        if (status === 404 || status === 410) await db.pushSubscription.deleteMany({ where: { id: s.id } });
        else log.warn({ status }, "push delivery failed");
      }
    }),
  );
}
