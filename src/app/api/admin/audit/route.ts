import { route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { db } from "@/lib/db";

export const GET = route(["ADMIN"], async ({ req, user, background }) => {
  const q = req.nextUrl.searchParams, before = Number(q.get("before")) || null, action = q.get("action");
  if (!background) await log(db, user, "VIEW_AUDIT_LOG");
  const [rows, broken] = await Promise.all([
    db.auditLog.findMany({ where: { practiceId: user.practiceId, ...(before && { seq: { lt: before } }), ...(action && { action }) }, orderBy: { seq: "desc" }, take: 100 }),
    db.$queryRaw<{ broken_seq: bigint }[]>`SELECT * FROM audit_verify()`,
  ]);
  const names = new Map((await db.user.findMany({ where: { practiceId: user.practiceId }, select: { id: true, name: true } })).map((n) => [n.id, n.name]));
  return { intact: broken.length === 0, rows: rows.map((r) => ({ seq: Number(r.seq), at: r.at.toISOString(), who: (r.userId && names.get(r.userId)) ?? "Unknown", role: r.role, action: r.action, entity: r.entity, entityId: r.entityId, detail: r.detail, ip: r.ip })) };
});
