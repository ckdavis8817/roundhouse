import type { AuditSuggestion, BillerQuery, Charge, ChargeLineItem, FaceSheetAsset, Patient } from "@/generated/prisma/client";
import { visibleTo } from "../access";
import { speechReady } from "../ai";
import type { Sticker } from "../ai/types";
import type { Facts } from "../coding/facts";
import type { Proposal } from "../coding/propose";
import { addDays, daysBetween, toDate, todayIn, toYmd } from "../dates";
import { db } from "../db";
import { enqueue } from "../jobs";
import type { SessionUser } from "../session";

type FullCharge = Charge & { lines: ChargeLineItem[]; suggestions: AuditSuggestion[]; queries?: BillerQuery[] };
export const chargeInclude = { lines: { orderBy: { position: "asc" } }, suggestions: { orderBy: { createdAt: "asc" } }, queries: { orderBy: { createdAt: "asc" } } } as const;

export const chargeDto = (c: FullCharge) => ({
  id: c.id, dos: toYmd(c.dos), status: c.status, visitType: c.visitType, transcript: c.transcript,
  soap: c.soap as (Facts["soap"] & { edited?: boolean }) | null,
  scribeStatus: c.scribeStatus, scribeError: c.scribeError, engine: c.aiEngine,
  proposal: c.proposal as Proposal | null, copied: !!c.copiedFromId, evolved: !!c.evolvedAt,
  submittedAt: c.submittedAt?.toISOString() ?? null,
  totalCents: c.lines.reduce((n, l) => n + l.feeCents * l.units, 0),
  lines: c.lines.map((l) => ({ code: l.code, kind: l.kind, label: l.label, modifiers: l.modifiers, units: l.units, feeCents: l.feeCents, source: l.source, evidence: l.evidence })),
  open: c.suggestions.filter((s) => s.status === "OPEN").map(suggestionDto),
  settled: c.suggestions.filter((s) => s.status === "ACCEPTED" || s.status === "DISMISSED").map(suggestionDto),
});
const suggestionDto = (s: AuditSuggestion) => ({
  id: s.id, rule: s.rule, severity: s.severity, title: s.title, message: s.message, evidence: s.evidence, currentCode: s.currentCode, suggestedCode: s.suggestedCode,
  suggestedModifier: s.suggestedModifier, deltaCents: s.deltaCents, status: s.status, reason: s.reason,
  fixable: !!(s.suggestedCode || s.suggestedModifier || ["MULTIPLE_VISITS", "CRITICAL_EXTRA_UNSUPPORTED", "BUNDLED_ALWAYS", "UNCERTAIN"].includes(s.rule)),
});
export const patientDto = (p: Patient) => ({
  id: p.id, name: `${p.lastName}, ${p.firstName}`, dob: toYmd(p.dob), gender: p.gender, allergies: p.allergies,
  insurance: [p.primaryCarrier && { carrier: p.primaryCarrier, id: p.primarySubscriberId, group: p.primaryGroupId }, p.secondaryCarrier && { carrier: p.secondaryCarrier, id: p.secondarySubscriberId, group: null }].filter((x) => !!x),
});
const assetDto = (a: FaceSheetAsset) => ({ id: a.id, clientKey: a.clientKey, status: a.status, issue: a.issue, note: a.matchNote, fields: a.extracted as Sticker | null, encounterId: a.encounterId, candidateId: a.candidateId, facilityId: a.facilityId });

export type ChargeDto = ReturnType<typeof chargeDto>;
export type SuggestionDto = ReturnType<typeof suggestionDto>;
export type Census = Awaited<ReturnType<typeof getCensus>>;
export type CensusPatient = Census["patients"][number];
export type AssetDto = ReturnType<typeof assetDto>;

/** Everything the rounding screen needs in one read, so it keeps working when the signal drops. */
export async function getCensus(u: SessionUser) {
  const today = todayIn(u.timezone), day = toDate(today);
  const [me, facilities, group, encounters, assets, queries, handoffs, favorites, sentToday] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: u.id }, include: { practice: true, callGroup: true } }),
    db.facility.findMany({ where: { practiceId: u.practiceId }, orderBy: { name: "asc" } }),
    u.callGroupId ? db.user.findMany({ where: { callGroupId: u.callGroupId, active: true }, orderBy: { name: "asc" } }) : [],
    db.encounter.findMany({
      where: { AND: [visibleTo(u), { status: "ACTIVE" }] }, orderBy: [{ room: "asc" }],
      include: {
        patient: { include: { identifiers: true, encounters: { where: { status: "DISCHARGED" }, orderBy: { dischargedAt: "desc" }, take: 1 } } },
        attending: true, assets: { where: { status: "DONE" }, orderBy: { createdAt: "desc" }, take: 1 },
        charges: { where: { dos: { lte: day } }, orderBy: { dos: "desc" }, take: 12, include: { ...chargeInclude, provider: true } },
      },
    }),
    db.faceSheetAsset.findMany({ where: { uploadedById: u.id, createdAt: { gt: new Date(Date.now() - 24 * 3600_000) } }, orderBy: { createdAt: "asc" } }),
    db.billerQuery.findMany({ where: { providerId: u.id, status: "OPEN" }, orderBy: { createdAt: "asc" }, include: { askedBy: true, charge: { include: { ...chargeInclude, encounter: { include: { patient: true } } } } } }),
    db.handoff.findMany({ where: { returnedAt: null, OR: [{ fromId: u.id }, { toId: u.id }], createdAt: { gt: new Date(Date.now() - 7 * 86400_000) } }, orderBy: { createdAt: "desc" }, include: { from: true, to: true, items: { include: { encounter: true } } } }),
    db.providerFavorite.findMany({ where: { userId: u.id } }),
    db.charge.findMany({ where: { providerId: u.id, dos: day, status: { not: "DRAFT" } }, include: { lines: true, encounter: { include: { patient: true } } }, orderBy: { submittedAt: "desc" } }),
  ]);

  // In-process jobs die with the process. Pick up anything that was left hanging.
  if (!process.env.REDIS_URL) {
    const stale = Date.now() - 120_000;
    for (const a of assets) if (["PENDING", "PROCESSING"].includes(a.status) && (a.processedAt ?? a.createdAt).getTime() < stale) await enqueue({ type: "asset", id: a.id });
    for (const e of encounters) for (const c of e.charges) if (c.providerId === u.id && ["PENDING", "PROCESSING"].includes(c.scribeStatus ?? "") && c.updatedAt.getTime() < stale) await enqueue({ type: "dictation", id: c.id });
  }

  const specialtyPicks = me.specialty ? await db.codeDictionary.findMany({ where: { specialties: { has: me.specialty } }, orderBy: [{ kind: "desc" }, { code: "asc" }] }) : [];
  const favCodes = await db.codeDictionary.findMany({ where: { code: { in: favorites.map((f) => f.code) } } });
  const yesterday = addDays(today, -1);
  const pick = (c: { code: string; kind: "ICD10" | "CPT"; label: string }) => ({ code: c.code, kind: c.kind, label: c.label });

  return {
    today, now: new Date().toISOString(), speechReady: speechReady(), demo: process.env.DEMO_MODE === "true", pushKey: process.env.VAPID_PUBLIC_KEY || null,
    me: { id: me.id, name: me.name, role: me.role, specialty: me.specialty, group: me.callGroup?.name ?? null },
    facilities: facilities.map((f) => ({ id: f.id, name: f.name, shortName: f.shortName })),
    partners: group.filter((g) => g.id !== u.id).map((g) => ({ id: g.id, name: g.name, credential: g.credential })),
    patients: encounters.map((e) => {
      const todays = e.charges.filter((c) => toYmd(c.dos) === today), mine = todays.find((c) => c.providerId === u.id);
      const last = e.charges.find((c) => toYmd(c.dos) < today && c.lines.length);
      const prior = e.patient.encounters[0];
      return {
        id: e.id, patient: { ...patientDto(e.patient), mrn: e.patient.identifiers.find((i) => i.facilityId === e.facilityId)?.mrn ?? null },
        facilityId: e.facilityId, room: e.room, admitDate: toYmd(e.admitDate), hospitalDay: daysBetween(toYmd(e.admitDate), today) + 1,
        attending: { id: e.attending.id, name: e.attending.name }, problems: e.problems as { code: string; label: string }[],
        photoId: e.assets[0]?.id ?? null,
        charge: mine ? chargeDto(mine) : null,
        billedToday: todays.some((c) => c.status !== "DRAFT"),
        billedBy: todays.find((c) => c.status !== "DRAFT")?.provider.name ?? null,
        missedYesterday: toYmd(e.admitDate) <= yesterday && !e.charges.some((c) => toYmd(c.dos) === yesterday && c.status !== "DRAFT"),
        last: last ? { dos: toYmd(last.dos), by: last.provider.name, transcript: last.transcript, codes: last.lines.map((l) => ({ code: l.code, kind: l.kind, label: l.label })) } : null,
        priorStay: prior ? { discharged: toYmd(prior.dischargedAt ?? prior.admitDate), problems: prior.problems as { code: string; label: string }[] } : null,
      };
    }),
    assets: assets.filter((a) => a.issue !== "Discarded").map(assetDto),
    queries: queries.map((q) => ({ id: q.id, question: q.question, code: q.code, askedBy: q.askedBy.name, at: q.createdAt.toISOString(), patient: `${q.charge.encounter.patient.lastName}, ${q.charge.encounter.patient.firstName}`, charge: chargeDto(q.charge) })),
    handoffs: handoffs.map((h) => ({ id: h.id, outgoing: h.fromId === u.id, from: h.from.name, to: h.to.name, note: h.note, at: h.createdAt.toISOString(), count: h.items.length, stillOut: h.items.filter((i) => i.encounter.status === "ACTIVE" && i.encounter.attendingId === h.toId).length, encounterIds: h.items.map((i) => i.encounterId) })),
    favorites: favCodes.map(pick), specialtyPicks: specialtyPicks.map(pick),
    sentToday: sentToday.map((c) => ({ id: c.id, encounterId: c.encounterId, patient: `${c.encounter.patient.lastName}, ${c.encounter.patient.firstName}`, status: c.status, codes: c.lines.filter((l) => l.kind === "CPT").map((l) => [l.code, ...l.modifiers].join("-")), totalCents: c.lines.reduce((n, l) => n + l.feeCents * l.units, 0) })),
  };
}
