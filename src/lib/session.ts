import { cookies } from "next/headers";
import type { Role } from "@/generated/prisma/enums";
import { log } from "./audit-log";
import { newToken, sha256 } from "./crypto";
import { db } from "./db";

export const COOKIE = "rh_session";
export const IDLE_MS = 15 * 60_000;
const MAX_MS = 12 * 3600_000;

export type SessionUser = {
  id: string; practiceId: string; role: Role; name: string; callGroupId: string | null; specialty: string | null;
  timezone: string; ip: string | null; sessionId: string;
};

export async function startSession(userId: string) {
  const token = newToken();
  await db.session.create({ data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + MAX_MS) } });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "strict", secure: process.env.APP_ORIGIN?.startsWith("https") ?? false, path: "/", maxAge: MAX_MS / 1000 });
}

/** `touch` is false for background polling, so an open tab does not keep an idle session alive. */
export async function currentUser(ip: string | null, touch: boolean): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const s = await db.session.findUnique({ where: { id: sha256(token) }, include: { user: { include: { practice: true } } } });
  if (!s || s.revokedAt || s.expiresAt < new Date() || !s.user.active) return null;
  const { user } = s;
  if (Date.now() - s.lastSeenAt.getTime() > IDLE_MS) {
    const ended = await db.session.updateMany({ where: { id: s.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (ended.count) await log(db, { ...user, ip }, "SESSION_TIMEOUT");
    return null;
  }
  if (touch) await db.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
  return { id: user.id, practiceId: user.practiceId, role: user.role, name: user.name, callGroupId: user.callGroupId, specialty: user.specialty, timezone: user.practice.timezone, ip, sessionId: s.id };
}

export async function endSession(sessionId: string) {
  await db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  (await cookies()).delete(COOKIE);
}
