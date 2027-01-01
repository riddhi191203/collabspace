import type { Tx } from "@collabspace/database";
import type { NotificationPrefs } from "@collabspace/shared";
import { db } from "./core";
import { env } from "./env";
import { enqueue, registerJob } from "./jobs";
import { sendMail } from "./mailer";
import { sendPush } from "./push";

export type NotificationKind = Exclude<keyof NotificationPrefs, "email">;
export const DEFAULT_PREFS: NotificationPrefs = {
  assignment: true,
  mention: true,
  comment: true,
  status: true,
  deadline: true,
  email: false,
};

export interface Notice {
  workspaceId: string;
  userIds: string[];
  actorId: string | null;
  kind: NotificationKind;
  title: string;
  link: string;
  dedupeKey: string;
}

const pushers = new Set<(userId: string) => void>();
export const onNotification = (fn: (userId: string) => void) => {
  pushers.add(fn);
  return () => void pushers.delete(fn);
};

export async function notify(tx: Tx, n: Notice) {
  const userIds = [...new Set(n.userIds)].filter((id) => id !== n.actorId);
  if (userIds.length) await enqueue(tx, "notify", { ...n, userIds });
}

registerJob<Notice>("notify", async (n) => {
  const members = await db.membership.findMany({
    where: { workspaceId: n.workspaceId, userId: { in: n.userIds } },
    include: { user: { select: { email: true } } },
  });
  for (const m of members) {
    const prefs = { ...DEFAULT_PREFS, ...(m.notificationPrefs as Partial<NotificationPrefs>) };
    if (!prefs[n.kind]) continue;
    const { count } = await db.notification.createMany({
      data: [
        {
          workspaceId: n.workspaceId,
          userId: m.userId,
          kind: n.kind,
          title: n.title,
          link: n.link,
          dedupeKey: n.dedupeKey,
        },
      ],
      skipDuplicates: true,
    });
    if (!count) continue;
    for (const push of pushers) push(m.userId);
    await sendPush(m.userId, { title: n.title, link: n.link });
    if (prefs.email)
      await sendMail({ to: m.user.email, subject: n.title, text: `${n.title}\n\n${env.APP_URL}${n.link}` });
  }
});
