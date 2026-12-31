import webpush from "web-push";
import { db } from "./db";

/** Lock screens are public, so a push never carries a name, a code or the question itself. */
export async function pushTo(userId: string, body: string) {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: sub } = process.env;
  if (!pub || !priv || !sub) return;
  webpush.setVapidDetails(sub, pub, priv);
  for (const t of await db.pushSubscription.findMany({ where: { userId } })) {
    try {
      await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify({ body }));
    } catch (e) {
      if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await db.pushSubscription.delete({ where: { id: t.id } }).catch(() => {});
    }
  }
}
