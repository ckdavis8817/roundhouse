import type { Charge, ChargeLineItem, VisitType } from "@/generated/prisma/client";
import { ApiError, notFound } from "../api";
import { log } from "../audit-log";
import { lookup } from "../codes";
import { audit, fingerprint } from "../coding/auditor";
import type { Facts } from "../coding/facts";
import { criticalCareUnits, EM_FAMILY } from "../coding/mdm";
import type { Proposal } from "../coding/propose";
import { db, type Tx } from "../db";
import { toDate, toYmd } from "../dates";
import type { SessionUser } from "../session";

const EDITABLE = ["DRAFT", "FLAGGED_QUERY"] as const;
type WithLines = Charge & { lines: ChargeLineItem[] };

/** Take the row lock first, so two taps can't race past a status check. */
export async function lockCharge(tx: Tx, where: { id: string; practiceId: string; providerId?: string }): Promise<WithLines> {
  await tx.$queryRaw`SELECT id FROM "Charge" WHERE id = ${where.id} FOR UPDATE`;
  const c = await tx.charge.findFirst({ where, include: { lines: { orderBy: { position: "asc" } } } });
  if (!c) throw notFound();
  return c;
}
export function assertEditable(c: Charge) {
  if (!(EDITABLE as readonly string[]).includes(c.status)) throw new ApiError(409, "This charge was already sent. Pull it back first to change it.");
}

/** Re-run every check and reconcile with what the doctor has already answered. */
export async function refreshAudit(tx: Tx, chargeId: string) {
  const c = await tx.charge.findUniqueOrThrow({ where: { id: chargeId }, include: { lines: true, provider: true, encounter: true } });
  const siblings = await tx.charge.findMany({ where: { encounterId: c.encounterId, id: { not: c.id }, status: { not: "DRAFT" } }, include: { lines: true, provider: true } });
  const sameTeam = siblings.filter((s) => s.providerId === c.providerId || (s.provider.callGroupId !== null && s.provider.callGroupId === c.provider.callGroupId && s.provider.specialty === c.provider.specialty));
  const prior = c.copiedFromId ? await tx.charge.findUnique({ where: { id: c.copiedFromId } }) : null;
  const emOf = (s: { lines: { code: string }[] }) => s.lines.find((l) => l.code in EM_FAMILY);
  // Include codes a rule might suggest, so every suggestion carries a fee.
  const dict = await lookup(tx, [...c.lines.map((l) => l.code), ...Object.keys(EM_FAMILY), "99291", "99292"]);
  const findings = audit({
    lines: c.lines, facts: c.facts as Facts | null, transcript: c.transcript, priorTranscript: prior?.transcript ?? null, visit: c.visitType,
    copied: !!c.copiedFromId, evolved: !!c.evolvedAt,
    priorInitial: sameTeam.some((s) => s.dos < c.dos && EM_FAMILY[emOf(s)?.code ?? ""] === "INITIAL"),
    partnerVisitToday: sameTeam.find((s) => s.providerId !== c.providerId && s.dos.getTime() === c.dos.getTime() && emOf(s))?.provider.name ?? null,
    info: (code) => { const d = dict.get(code); return d && { label: d.label, feeCents: d.feeCents, globalDays: d.globalDays, hint: d.specificityHint, family: d.family }; },
  });
  const seen = await tx.auditSuggestion.findMany({ where: { chargeId } });
  const prints = new Set<string>();
  for (const f of findings) {
    const fp = fingerprint(f);
    if (prints.has(fp)) continue;
    prints.add(fp);
    const data = { rule: f.rule, severity: f.severity, title: f.title, message: f.message, evidence: f.evidence, currentCode: f.currentCode ?? null, suggestedCode: f.suggestedCode ?? null, suggestedModifier: f.suggestedModifier ?? null, deltaCents: f.deltaCents };
    const old = seen.find((s) => s.fingerprint === fp);
    if (!old) await tx.auditSuggestion.create({ data: { chargeId, fingerprint: fp, ...data } });
    // A dismissed finding stays dismissed. Anything else that is true again is open again.
    else if (old.status !== "DISMISSED" || f.severity === "BLOCK") await tx.auditSuggestion.update({ where: { id: old.id }, data: { ...data, status: "OPEN", resolvedAt: null, resolvedById: null, reason: null } });
  }
  await tx.auditSuggestion.updateMany({ where: { chargeId, status: "OPEN", fingerprint: { notIn: [...prints] } }, data: { status: "RESOLVED" } });
}

export async function addLines(tx: Tx, charge: WithLines, codes: { code: string; units?: number; modifiers?: string[]; evidence?: string | null }[], source: ChargeLineItem["source"]) {
  const dict = await lookup(tx, codes.map((c) => c.code));
  const have = new Set(charge.lines.map((l) => l.code));
  let position = Math.max(0, ...charge.lines.map((l) => l.position + 1));
  for (const c of codes) {
    const d = dict.get(c.code);
    if (!d) throw new ApiError(400, `${c.code} is not in the code list`);
    if (have.has(c.code)) continue;
    have.add(c.code);
    await tx.chargeLineItem.create({ data: { chargeId: charge.id, kind: d.kind, code: d.code, label: d.label, feeCents: d.feeCents, units: c.units ?? 1, modifiers: c.modifiers ?? [], evidence: c.evidence, position: position++, source } });
  }
}

/** Sickest diagnosis first. That order is what the payer sees. */
async function sortDiagnoses(tx: Tx, chargeId: string) {
  const lines = await tx.chargeLineItem.findMany({ where: { chargeId, kind: "ICD10" }, orderBy: { position: "asc" } });
  const dict = await lookup(tx, lines.map((l) => l.code));
  lines.sort((a, b) => (dict.get(b.code)?.acuity ?? 0) - (dict.get(a.code)?.acuity ?? 0));
  for (const [i, l] of lines.entries()) await tx.chargeLineItem.update({ where: { id: l.id }, data: { position: 100 + i } });
}

export async function openCharge(tx: Tx, u: SessionUser, enc: { id: string; admitDate: Date }, dos: string, opts: { evolve?: boolean; fromRadar?: boolean } = {}): Promise<WithLines> {
  const key = { encounterId_providerId_dos: { encounterId: enc.id, providerId: u.id, dos: toDate(dos) } };
  await tx.$queryRaw`SELECT id FROM "Encounter" WHERE id = ${enc.id} FOR UPDATE`;
  const old = await tx.charge.findUnique({ where: key, include: { lines: true } });
  if (old) return old;
  const prior = await tx.charge.findFirst({ where: { encounterId: enc.id, dos: { lt: toDate(dos) }, lines: { some: {} } }, orderBy: [{ dos: "desc" }, { updatedAt: "desc" }], include: { lines: { orderBy: { position: "asc" } } } });
  const visitType: VisitType = prior || toYmd(enc.admitDate) < dos ? "SUBSEQUENT" : "INITIAL";
  const evolve = opts.evolve && prior;
  if (opts.evolve && !prior) throw new ApiError(409, "There is no earlier visit to start from");
  const c = await tx.charge.create({ data: { practiceId: u.practiceId, encounterId: enc.id, providerId: u.id, dos: toDate(dos), visitType, copiedFromId: evolve ? prior.id : null, fromRadar: !!opts.fromRadar }, include: { lines: true } });
  if (evolve) {
    // Diagnoses and a follow-up level carry over. Procedures and first-visit codes never do.
    await addLines(tx, c, prior.lines.filter((l) => l.kind === "ICD10" || EM_FAMILY[l.code] === "SUBSEQUENT").map((l) => ({ code: l.code })), "COPY");
    await log(tx, u, "CHARGE_COPIED", "Charge", c.id, { from: prior.id, dos });
  } else await log(tx, u, "CHARGE_STARTED", "Charge", c.id, { dos, fromRadar: !!opts.fromRadar });
  await refreshAudit(tx, c.id);
  return tx.charge.findUniqueOrThrow({ where: { id: c.id }, include: { lines: true } });
}

export type ChargeAction =
  | { type: "acceptProposal"; codes: string[] }
  | { type: "addCode"; code: string }
  | { type: "removeCode"; code: string }
  | { type: "toggleModifier"; code: string; modifier: string }
  | { type: "setUnits"; code: string; units: number }
  | { type: "saveSoap"; soap: Facts["soap"] }
  | { type: "accept"; suggestionId: string }
  | { type: "dismiss"; suggestionId: string; reason?: string }
  | { type: "submit" }
  | { type: "recall" };

export async function applyAction(u: SessionUser, chargeId: string, a: ChargeAction) {
  // Commit a fresh audit first. If submit is then refused and rolls back, the doctor still sees why.
  if (a.type === "submit") await db.$transaction(async (tx) => { if ((await lockCharge(tx, { id: chargeId, practiceId: u.practiceId, providerId: u.id })).status === "DRAFT") await refreshAudit(tx, chargeId); }, { timeout: 15_000 });
  await db.$transaction(async (tx) => {
    const c = await lockCharge(tx, { id: chargeId, practiceId: u.practiceId, providerId: u.id });
    if (a.type === "recall") return recall(tx, u, c);
    assertEditable(c);
    const line = "code" in a ? c.lines.find((l) => l.code === a.code) : undefined;
    const need = () => { if (!line) throw notFound(); return line; };
    const edited = (detail: Record<string, string | number>) => log(tx, u, "CHARGE_EDITED", "Charge", c.id, { op: a.type, ...detail });

    switch (a.type) {
      case "acceptProposal": {
        const p = c.proposal as Proposal | null;
        if (!p) throw new ApiError(409, "Those suggestions are gone. Dictate again.");
        let picked = p.codes.filter((x) => a.codes.includes(x.code));
        const mine = c.lines.find((l) => l.code in EM_FAMILY), theirs = picked.find((x) => x.code in EM_FAMILY);
        if (mine && theirs) {
          // Keep a level that is already on the charge and let the audit argue about it. Only a different kind of visit replaces it.
          if (EM_FAMILY[mine.code] === EM_FAMILY[theirs.code]) picked = picked.filter((x) => x !== theirs);
          else await tx.chargeLineItem.delete({ where: { id: mine.id } });
        }
        await addLines(tx, c, picked, "AI");
        await sortDiagnoses(tx, c.id);
        await tx.charge.update({ where: { id: c.id }, data: { visitType: p.visit, proposal: undefined } });
        await tx.$executeRaw`UPDATE "Charge" SET proposal = NULL WHERE id = ${c.id}`;
        await log(tx, u, "AI_CODES_ACCEPTED", "Charge", c.id, { engine: c.aiEngine, offered: p.codes.map((x) => x.code), accepted: picked.map((x) => x.code) });
        break;
      }
      case "addCode":
        await addLines(tx, c, [{ code: a.code }], "PROVIDER");
        await sortDiagnoses(tx, c.id);
        await edited({ code: a.code });
        break;
      case "removeCode":
        await tx.chargeLineItem.delete({ where: { id: need().id } });
        await edited({ code: a.code });
        break;
      case "toggleModifier": {
        const l = need();
        if (l.kind !== "CPT") throw new ApiError(400, "Modifiers go on visit and procedure codes");
        await tx.chargeLineItem.update({ where: { id: l.id }, data: { modifiers: l.modifiers.includes(a.modifier) ? l.modifiers.filter((m) => m !== a.modifier) : [...l.modifiers, a.modifier] } });
        await edited({ code: a.code, modifier: a.modifier });
        break;
      }
      case "setUnits":
        await tx.chargeLineItem.update({ where: { id: need().id }, data: { units: a.units } });
        await edited({ code: a.code, units: a.units });
        break;
      case "saveSoap":
        await tx.charge.update({ where: { id: c.id }, data: { soap: { ...a.soap, edited: true } } });
        await edited({});
        break;
      case "accept": await acceptSuggestion(tx, u, c, a.suggestionId); break;
      case "dismiss": {
        const s = await tx.auditSuggestion.findFirst({ where: { id: a.suggestionId, chargeId: c.id, status: "OPEN" } });
        if (!s) break;
        if (s.severity === "BLOCK") throw new ApiError(409, "This one has to be fixed before the charge can go out");
        if (s.severity === "WARN" && !a.reason?.trim()) throw new ApiError(400, "Say why in a few words. Your biller will see it.");
        await tx.auditSuggestion.update({ where: { id: s.id }, data: { status: "DISMISSED", reason: a.reason?.trim(), resolvedById: u.id, resolvedAt: new Date() } });
        await log(tx, u, "SUGGESTION_DISMISSED", "Charge", c.id, { rule: s.rule, current: s.currentCode, suggested: s.suggestedCode ?? s.suggestedModifier });
        break;
      }
      case "submit": return submit(tx, u, c);
    }
    await refreshAudit(tx, c.id);
  }, { timeout: 15_000 });
}

async function acceptSuggestion(tx: Tx, u: SessionUser, c: WithLines, id: string) {
  const s = await tx.auditSuggestion.findFirst({ where: { id, chargeId: c.id, status: "OPEN" } });
  if (!s) return;
  const cur = c.lines.find((l) => l.code === s.currentCode);
  const facts = c.facts as Facts | null;
  if (s.suggestedModifier && cur) await tx.chargeLineItem.update({ where: { id: cur.id }, data: { modifiers: [...new Set([...cur.modifiers, s.suggestedModifier])] } });
  else if (s.suggestedCode) {
    const units = s.suggestedCode === "99292" ? criticalCareUnits(facts?.criticalCareMinutes ?? null).extra : 1;
    const existing = c.lines.find((l) => l.code === s.suggestedCode);
    if (cur) await tx.chargeLineItem.delete({ where: { id: cur.id } });
    if (existing) await tx.chargeLineItem.update({ where: { id: existing.id }, data: { units } });
    else {
      await addLines(tx, { ...c, lines: c.lines.filter((l) => l !== cur) }, [{ code: s.suggestedCode, units, modifiers: cur?.modifiers, evidence: s.message }], "AUDIT");
      if (cur?.kind === "ICD10") await sortDiagnoses(tx, c.id);
    }
    if (EM_FAMILY[s.suggestedCode]) await tx.charge.update({ where: { id: c.id }, data: { visitType: EM_FAMILY[s.suggestedCode] } });
  } else if (cur && ["MULTIPLE_VISITS", "CRITICAL_EXTRA_UNSUPPORTED", "BUNDLED_ALWAYS", "UNCERTAIN"].includes(s.rule)) await tx.chargeLineItem.delete({ where: { id: cur.id } });
  else throw new ApiError(409, "This one needs your own edit");
  await tx.auditSuggestion.update({ where: { id: s.id }, data: { status: "ACCEPTED", resolvedById: u.id, resolvedAt: new Date() } });
  await log(tx, u, "SUGGESTION_ACCEPTED", "Charge", c.id, { rule: s.rule, from: s.currentCode, to: s.suggestedCode ?? s.suggestedModifier, deltaCents: s.deltaCents });
}

async function submit(tx: Tx, u: SessionUser, c: WithLines) {
  if (c.status !== "DRAFT") throw new ApiError(409, "Answer the biller's question to send this back");
  if (c.scribeStatus === "PENDING" || c.scribeStatus === "PROCESSING") throw new ApiError(409, "Still reading your dictation. Give it a second.");
  const open = await tx.auditSuggestion.count({ where: { chargeId: c.id, status: "OPEN", severity: { not: "INFO" } } });
  if (open) throw new ApiError(409, `${open} thing${open > 1 ? "s" : ""} to settle first`, { needsReview: true });
  await tx.charge.update({ where: { id: c.id }, data: { status: "SUBMITTED", submittedAt: new Date() } });
  await tx.$executeRaw`UPDATE "Charge" SET proposal = NULL WHERE id = ${c.id}`;
  const leaving = c.lines.some((l) => ["DISCHARGE", "SAMEDAY"].includes(EM_FAMILY[l.code]));
  await tx.encounter.update({
    where: { id: c.encounterId },
    data: { problems: c.lines.filter((l) => l.kind === "ICD10").map((l) => ({ code: l.code, label: l.label })), ...(leaving && { status: "DISCHARGED", dischargedAt: new Date() }) },
  });
  await log(tx, u, "CHARGE_SUBMITTED", "Charge", c.id, { codes: c.lines.map((l) => [l.code, ...l.modifiers].join("-")) });
  if (leaving) await log(tx, u, "PATIENT_DISCHARGED", "Encounter", c.encounterId);
}

async function recall(tx: Tx, u: SessionUser, c: WithLines) {
  if (c.status !== "SUBMITTED") throw new ApiError(409, "Your biller has already worked this one. Ask them to send it back.");
  await tx.charge.update({ where: { id: c.id }, data: { status: "DRAFT", submittedAt: null } });
  if (c.lines.some((l) => ["DISCHARGE", "SAMEDAY"].includes(EM_FAMILY[l.code]))) await tx.encounter.update({ where: { id: c.encounterId }, data: { status: "ACTIVE", dischargedAt: null } });
  await log(tx, u, "CHARGE_RECALLED", "Charge", c.id);
}
