import { ApiError, notFound } from "../api";
import { log } from "../audit-log";
import { db } from "../db";
import type { Batch } from "../export/build";
import type { SessionUser } from "../session";

export async function createBatch(u: SessionUser, chargeIds?: string[]) {
  return db.$transaction(async (tx) => {
    const where = { practiceId: u.practiceId, status: "VERIFIED" as const, ...(chargeIds && { id: { in: chargeIds } }) };
    const ready = await tx.charge.findMany({ where, select: { id: true } });
    if (!ready.length) throw new ApiError(409, "Nothing verified to export yet");
    const batch = await tx.exportBatch.create({ data: { practiceId: u.practiceId, createdById: u.id } });
    const moved = await tx.charge.updateMany({ where: { id: { in: ready.map((r) => r.id) }, status: "VERIFIED" }, data: { status: "EXPORTED_TO_PMS", exportedAt: new Date(), exportBatchId: batch.id } });
    if (moved.count !== ready.length) throw new ApiError(409, "The list changed while exporting. Try again.");
    await log(tx, u, "EXPORT_CREATED", "ExportBatch", batch.id, { charges: ready.map((r) => r.id) });
    return { id: batch.id, count: moved.count };
  });
}

const split = (n: string) => { const p = n.split(" "); return { firstName: p.slice(0, -1).join(" "), lastName: p.at(-1) ?? n }; };

export async function loadBatch(u: SessionUser, id: string): Promise<Batch> {
  const b = await db.exportBatch.findFirst({
    where: { id, practiceId: u.practiceId },
    include: { practice: true, charges: { orderBy: [{ dos: "asc" }, { id: "asc" }], include: { provider: true, lines: { orderBy: { position: "asc" } }, encounter: { include: { facility: true, patient: { include: { identifiers: true } } } } } } },
  });
  if (!b) throw notFound();
  return {
    id: b.id, createdAt: b.createdAt,
    claims: b.charges.map((c) => {
      const e = c.encounter, p = e.patient;
      return {
        id: c.id, dos: c.dos, admitDate: e.admitDate, dischargeDate: e.dischargedAt,
        patient: { id: p.id, firstName: p.firstName, lastName: p.lastName, dob: p.dob, gender: p.gender, mrn: p.identifiers.find((i) => i.facilityId === e.facilityId)?.mrn ?? null, primary: [p.primaryCarrier, p.primarySubscriberId, p.primaryGroupId], secondary: [p.secondaryCarrier, p.secondarySubscriberId] },
        provider: { ...split(c.provider.name), npi: c.provider.npi ?? "" }, facility: e.facility, practice: b.practice,
        dx: c.lines.filter((l) => l.kind === "ICD10"), services: c.lines.filter((l) => l.kind === "CPT"),
      };
    }),
  };
}
