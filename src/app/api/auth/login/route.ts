import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, clientIp, errorResponse, sameOrigin } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { checkPassword, hashPassword } from "@/lib/crypto";
import { db } from "@/lib/db";
import { startSession } from "@/lib/session";

const Body = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) });
const MAX_TRIES = 5, LOCK_MS = 15 * 60_000;
const decoy = hashPassword("no such account");

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) throw new ApiError(403, "Cross-site request refused");
    const { email, password } = Body.parse(await req.json()), ip = clientIp(req);
    const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
    const locked = !!user?.lockedUntil && user.lockedUntil > new Date();
    // Always do the slow hash, so response time doesn't reveal which emails exist.
    const good = await checkPassword(password, user?.passwordHash ?? (await decoy));
    if (!user || !user.active || locked || !good) {
      if (user && !locked) {
        const n = await db.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 } } });
        if (n.failedLogins >= MAX_TRIES) await db.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + LOCK_MS), failedLogins: 0 } });
      }
      await log(db, { ...(user ?? {}), ip }, "LOGIN_FAILED", undefined, undefined, { locked });
      throw new ApiError(401, "That email and password don't match. After 5 tries the account locks for 15 minutes.");
    }
    await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    await startSession(user.id);
    await log(db, { ...user, ip }, "LOGIN");
    return NextResponse.json({ id: user.id, role: user.role }, { headers: { "cache-control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}
