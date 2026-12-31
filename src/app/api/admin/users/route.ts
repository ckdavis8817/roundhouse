import { z } from "zod";
import { ApiError, notFound, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { hashPassword } from "@/lib/crypto";
import { db } from "@/lib/db";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name: z.string().trim().min(3).max(100), email: z.email().max(200), role: z.enum(["PROVIDER", "GROUP_LEAD", "BILLER", "ADMIN"]), password: z.string().min(12, "needs 12 or more characters").max(200), npi: z.string().regex(/^\d{10}$/, "must be 10 digits").optional() }),
  z.object({ action: z.literal("setActive"), id: z.string(), active: z.boolean() }),
]);

export const GET = route(["ADMIN"], async ({ user }) =>
  (await db.user.findMany({ where: { practiceId: user.practiceId }, orderBy: [{ role: "asc" }, { name: "asc" }], include: { callGroup: true } }))
    .map((u) => ({ id: u.id, name: u.name, credential: u.credential, email: u.email, role: u.role, group: u.callGroup?.name ?? null, active: u.active })));

export const POST = route(["ADMIN"], async ({ req, user }) => {
  const b = Body.parse(await req.json());
  await db.$transaction(async (tx) => {
    if (b.action === "create") {
      if (await tx.user.count({ where: { email: b.email.toLowerCase() } })) throw new ApiError(409, "That email is already in use");
      const clinical = b.role === "PROVIDER" || b.role === "GROUP_LEAD";
      if (clinical && !b.npi) throw new ApiError(400, "Providers need an NPI to bill");
      const group = clinical ? await tx.callGroup.findFirst({ where: { practiceId: user.practiceId } }) : null;
      const u = await tx.user.create({ data: { practiceId: user.practiceId, name: b.name, email: b.email.toLowerCase(), role: b.role, npi: b.npi, callGroupId: group?.id, passwordHash: await hashPassword(b.password) } });
      await log(tx, user, "USER_CHANGED", "User", u.id, { created: b.role });
    } else {
      if (b.id === user.id) throw new ApiError(409, "You can't turn off your own account");
      const r = await tx.user.updateMany({ where: { id: b.id, practiceId: user.practiceId }, data: { active: b.active } });
      if (!r.count) throw notFound();
      if (!b.active) await tx.session.updateMany({ where: { userId: b.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await log(tx, user, "USER_CHANGED", "User", b.id, { active: b.active });
    }
  });
});
