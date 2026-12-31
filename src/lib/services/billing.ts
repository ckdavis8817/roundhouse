import type { ChargeStatus } from "@/generated/prisma/enums";
import { ApiError, notFound } from "../api";
import { log } from "../audit-log";
import { dictionary } from "../codes";
import { EM_FAMILY } from "../coding/mdm";
import { toYmd } from "../dates";
import { db } from "../db";
import { pushTo } from "../notify";
import type { SessionUser } from "../session";
import { chargeDto, chargeInclude, patientDto } from "./census";
import { addLines, lockCharge, refreshAudit } from "./charge";

const PIPELINE: ChargeStatus[] = ["DRAFT", "SUBMITTED", "FLAGGED_QUERY", "VERIFIED", "EXPORTED_TO_PMS"];

export async function listSuperbills(u: SessionUser, status: ChargeStatus) {
  const [counts, rows] = await Promise.all([
    db.charge.groupBy({ by: ["status"], where: { practiceId: u.practiceId }, _count: true }),
    // Drafts are the doctor's until sent, so billers get a count and nothing else.
    status === "DRAFT" ? [] : db.charge.findMany({
      where: { practiceId: u.practiceId, status }, orderBy: [{ submittedAt: "desc" }], take: 200,
      include: { lines: { orderBy: { position: "asc" } }, provider: true, encounter: { include: { patient: true, facility: true } }, queries: { where: { status: "OPEN" } } },
    }),
  ]);
  return {
    counts: Object.fromEntries(PIPELINE.map((s) => [s, counts.find((c) => c.status === s)?._count ?? 0])) as Record<ChargeStatus, number>,
    rows: rows.map((c) => ({
      id: c.id, patient: `${c.encounter.patient.lastName}, ${c.encounter.patient.firstName}`, facility: c.encounter.facility.shortName, provider: c.provider.name, dos: toYmd(c.dos), status: c.status,
      submittedAt: c.submittedAt?.toISOString() ?? null, cpt: c.lines.filter((l) => l.kind === "CPT").map((l) => [l.code, ...l.modifiers].join("-")), dx: c.lines.filter((l) => l.kind === "ICD10").map((l) => l.code),
      totalCents: c.lines.reduce((n, l) => n + l.feeCents * l.units, 0), question: c.queries[0]?.question ?? null, exportBatchId: c.exportBatchId,
    })),
  };
}
export type Superbills = Awaited<ReturnType<typeof listSuperbills>>;

export async function getSuperbill(u: SessionUser, id: string) {
  const c = await db.charge.findFirst({
    where: { id, practiceId: u.practiceId, status: { not: "DRAFT" } },
    include: { ...chargeInclude, provider: true, encounter: { include: { patient: { include: { identifiers: true } }, facility: true, assets: { where: { status: "DONE" }, orderBy: { createdAt: "desc" }, include: { pages: { select: { pageIndex: true }, orderBy: { pageIndex: "asc" } } } } } } },
  });
  if (!c) throw notFound();
  await log(db, u, "VIEW_CHARGE", "Charge", id);
  const e = c.encounter;
  return {
    charge: chargeDto(c), provider: `${c.provider.name}${c.provider.credential ? `, ${c.provider.credential}` : ""}`,
    patient: { ...patientDto(e.patient), mrn: e.patient.identifiers.find((i) => i.facilityId === e.facilityId)?.mrn ?? null },
    facility: e.facility.name, room: e.room, admitDate: toYmd(e.admitDate),
    photos: e.assets.flatMap((a) => a.pages.map((p) => `/api/assets/${a.id}/pages/${p.pageIndex}`)),
    queries: c.queries.map((q) => ({ id: q.id, question: q.question, answer: q.answer, code: q.code, at: q.createdAt.toISOString(), answeredAt: q.answeredAt?.toISOString() ?? null })),
  };
}
export type Superbill = Awaited<ReturnType<typeof getSuperbill>>;

export async function askDoctor(u: SessionUser, id: string, question: string, code?: string) {
  const providerId = await db.$transaction(async (tx) => {
    const c = await lockCharge(tx, { id, practiceId: u.practiceId });
    if (c.status !== "SUBMITTED") throw new ApiError(409, "This charge has moved on. Refresh.");
    await tx.billerQuery.create({ data: { chargeId: id, askedById: u.id, providerId: c.providerId, question: question.trim(), code: c.lines.some((l) => l.code === code) ? code : null } });
    await tx.charge.update({ where: { id }, data: { status: "FLAGGED_QUERY" } });
    await log(tx, u, "QUERY_SENT", "Charge", id, { code: code ?? null });
    return c.providerId;
  });
  await pushTo(providerId, "Your biller has a quick question.");
}

export async function setVerified(u: SessionUser, id: string, verified: boolean) {
  await db.$transaction(async (tx) => {
    const c = await lockCharge(tx, { id, practiceId: u.practiceId });
    if (c.status !== (verified ? "SUBMITTED" : "VERIFIED")) throw new ApiError(409, "This charge has moved on. Refresh.");
    await tx.charge.update({ where: { id }, data: { status: verified ? "VERIFIED" : "SUBMITTED", verifiedAt: verified ? new Date() : null } });
    await log(tx, u, verified ? "CHARGE_VERIFIED" : "CHARGE_UNVERIFIED", "Charge", id);
  });
}

/** Codes a doctor can swap to from a question: right for left, stage 3a for 3b. */
export async function siblings(code: string) {
  const all = await dictionary(), fam = all.get(code)?.family;
  return fam ? [...all.values()].filter((d) => d.family === fam && d.code !== code).map((d) => ({ code: d.code, label: d.label })) : [];
}

export async function answerQuery(u: SessionUser, queryId: string, answer: string, swapTo?: string) {
  await db.$transaction(async (tx) => {
    const q = await tx.billerQuery.findFirst({ where: { id: queryId, providerId: u.id, status: "OPEN" } });
    if (!q) throw notFound();
    const c = await lockCharge(tx, { id: q.chargeId, practiceId: u.practiceId, providerId: u.id });
    if (c.status !== "FLAGGED_QUERY") throw new ApiError(409, "This question is already settled");
    const old = c.lines.find((l) => l.code === q.code);
    if (swapTo) {
      if (!old || !(await siblings(old.code)).some((s) => s.code === swapTo)) throw new ApiError(400, "That code can't replace this one");
      await tx.chargeLineItem.delete({ where: { id: old.id } });
      await addLines(tx, { ...c, lines: c.lines.filter((l) => l !== old) }, [{ code: swapTo, modifiers: old.modifiers, evidence: answer }], "PROVIDER");
      const now = await tx.chargeLineItem.findUnique({ where: { chargeId_code: { chargeId: c.id, code: swapTo } } });
      if (now) await tx.chargeLineItem.update({ where: { id: now.id }, data: { position: old.position } });
      if (EM_FAMILY[swapTo]) await tx.charge.update({ where: { id: c.id }, data: { visitType: EM_FAMILY[swapTo] } });
    }
    await tx.billerQuery.update({ where: { id: q.id }, data: { status: "ANSWERED", answer, answeredAt: new Date() } });
    await refreshAudit(tx, c.id);
    if (await tx.auditSuggestion.count({ where: { chargeId: c.id, status: "OPEN", severity: "BLOCK" } })) throw new ApiError(409, "That code isn't supported by your note yet. Open the charge and add what's missing first.");
    if (!(await tx.billerQuery.count({ where: { chargeId: c.id, status: "OPEN" } }))) await tx.charge.update({ where: { id: c.id }, data: { status: "SUBMITTED" } });
    await log(tx, u, "QUERY_ANSWERED", "Charge", c.id, { from: swapTo ? q.code : null, to: swapTo ?? null });
  });
}
