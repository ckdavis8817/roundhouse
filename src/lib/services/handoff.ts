import { ApiError, notFound } from "../api";
import { log } from "../audit-log";
import { EM_FAMILY } from "../coding/mdm";
import { toYmd } from "../dates";
import { db } from "../db";
import { pushTo } from "../notify";
import type { SessionUser } from "../session";

export async function handOff(u: SessionUser, toId: string, encounterIds: string[], note?: string) {
  if (!u.callGroupId) throw new ApiError(409, "You're not in a call group yet. Ask your admin.");
  const to = await db.user.findFirst({ where: { id: toId, callGroupId: u.callGroupId, active: true, NOT: { id: u.id } } });
  if (!to) throw new ApiError(400, "Pick someone in your call group");
  const id = await db.$transaction(async (tx) => {
    // Doctors sign out their own patients. A group lead can move anyone's in the group.
    const lead = u.role === "GROUP_LEAD";
    const list = await tx.encounter.findMany({
      where: { id: { in: encounterIds }, practiceId: u.practiceId, status: "ACTIVE", ...(lead ? { attending: { callGroupId: u.callGroupId } } : { attendingId: u.id }) },
      include: { patient: true, charges: { orderBy: { dos: "desc" }, take: 1, include: { lines: true } } },
    });
    if (!list.length || list.length !== new Set(encounterIds).size) throw new ApiError(409, "Your list changed. Refresh and try again.");
    const h = await tx.handoff.create({
      data: {
        practiceId: u.practiceId, fromId: u.id, toId, note: note?.trim() || null,
        items: { create: list.map((e) => ({ encounterId: e.id, snapshot: { fromAttendingId: e.attendingId, problems: e.problems ?? [], allergies: e.patient.allergies, lastVisit: e.charges[0] ? { dos: toYmd(e.charges[0].dos), code: e.charges[0].lines.find((l) => l.code in EM_FAMILY)?.code ?? null } : null } })) },
      },
    });
    await tx.encounter.updateMany({ where: { id: { in: list.map((e) => e.id) } }, data: { attendingId: toId } });
    await log(tx, u, "HANDOFF_SENT", "Handoff", h.id, { to: toId, encounters: encounterIds });
    return h.id;
  });
  await pushTo(toId, "You have new sign-out patients.");
  return { id };
}

/** Monday morning: everyone still in the hospital goes back to whoever had them. */
export async function takeBack(u: SessionUser, handoffId: string) {
  return db.$transaction(async (tx) => {
    const h = await tx.handoff.findFirst({ where: { id: handoffId, practiceId: u.practiceId, returnedAt: null, OR: [{ fromId: u.id }, { toId: u.id }] }, include: { items: { include: { encounter: true } } } });
    if (!h) throw notFound();
    const back = h.items.filter((i) => i.encounter.status === "ACTIVE" && i.encounter.attendingId === h.toId);
    for (const i of back) await tx.encounter.update({ where: { id: i.encounterId }, data: { attendingId: (i.snapshot as { fromAttendingId: string }).fromAttendingId } });
    await tx.handoff.update({ where: { id: h.id }, data: { returnedAt: new Date() } });
    await log(tx, u, "HANDOFF_RETURNED", "Handoff", h.id, { returned: back.map((b) => b.encounterId) });
    return { returned: back.length };
  });
}
