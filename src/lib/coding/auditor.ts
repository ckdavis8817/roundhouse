import type { Facts } from "./facts";
import { criticalCareUnits, EM_FAMILY, LEVEL_NAME, supportedVisit, type Visit } from "./mdm";
import { DIALYSIS, EDITS, NEEDS_26 } from "./ncci";

export type Line = { kind: "ICD10" | "CPT"; code: string; modifiers: string[]; units: number; source: string };
export type CodeInfo = { label: string; feeCents: number; globalDays: number | null; hint: string | null; family: string | null };
export type AuditInput = {
  lines: Line[];
  facts: Facts | null;
  transcript: string | null;
  priorTranscript: string | null;
  visit: Visit;
  copied: boolean;
  evolved: boolean;
  /** An earlier first-visit code by this provider or a same-specialty partner on this stay. */
  priorInitial: boolean;
  /** A same-specialty partner who already billed a visit for this patient today. */
  partnerVisitToday: string | null;
  info: (code: string) => CodeInfo | undefined;
};
/**
 * BLOCK must be fixed. WARN and REVENUE must be answered (accept, or dismiss with a reason). INFO is advice.
 * current + suggested code = swap. Suggested code alone = add. Current + modifier = add modifier. `remove` = drop current.
 */
export type Finding = {
  rule: string; severity: "BLOCK" | "WARN" | "REVENUE" | "INFO"; title: string; message: string; evidence: string[];
  currentCode?: string; suggestedCode?: string; suggestedModifier?: string; remove?: boolean; deltaCents: number;
};

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]+/g) ?? []);
export function similarity(a: string, b: string) {
  const A = words(a), B = words(b);
  const shared = [...A].filter((w) => B.has(w)).length;
  return shared / Math.max(1, A.size + B.size - shared);
}

export function audit(x: AuditInput): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, "deltaCents" | "evidence"> & Partial<Pick<Finding, "deltaCents" | "evidence">>) => out.push({ deltaCents: 0, evidence: [], ...f });
  const fee = (c: string) => x.info(c)?.feeCents ?? 0;
  const dx = x.lines.filter((l) => l.kind === "ICD10"), cpt = x.lines.filter((l) => l.kind === "CPT");
  const has = (c: string) => cpt.find((l) => l.code === c);
  const em = cpt.filter((l) => l.code in EM_FAMILY);
  const visit = em[0];
  const f = x.facts;

  if (!cpt.length) add({ rule: "NO_SERVICE", severity: "BLOCK", title: "No visit or procedure code yet", message: "Add what you did today. Nothing gets paid without it." });
  if (!dx.length) add({ rule: "NO_DIAGNOSIS", severity: "BLOCK", title: "No diagnosis yet", message: "Add at least one diagnosis that you treated today." });
  if (x.copied && !x.evolved) add({ rule: "STALE_COPY", severity: "BLOCK", title: "Say what changed today", message: "This started from an earlier visit. Dictate today's update so the note stands on its own in an audit." });
  if (x.transcript && x.priorTranscript && similarity(x.transcript, x.priorTranscript) > 0.9)
    add({ rule: "CLONED_NOTE", severity: "WARN", title: "Today's note matches the last one", message: "Payers flag near-identical notes. Add what is different today: exam, labs, or plan." });
  if (em.length > 1) add({ rule: "MULTIPLE_VISITS", severity: "BLOCK", title: "Two visit codes on one day", message: `Keep one of ${em.map((l) => l.code).join(" and ")}.`, currentCode: em[1].code, remove: true });
  if (x.partnerVisitToday && em.length) add({ rule: "PARTNER_VISIT", severity: "WARN", title: `${x.partnerVisitToday} already billed a visit today`, message: "Same group and same specialty counts as one doctor. The second visit will be denied unless it was for a different problem." });
  if (visit && EM_FAMILY[visit.code] === "INITIAL" && x.priorInitial) {
    const to = f ? supportedVisit(f, "SUBSEQUENT").code : "9923" + visit.code[4];
    add({ rule: "SECOND_INITIAL", severity: "WARN", title: "First-visit code already used this stay", message: "Your group already billed the first visit. Use a follow-up code.", currentCode: visit.code, suggestedCode: to, deltaCents: fee(to) - fee(visit.code) });
  }

  // Critical care
  const cc = f?.criticalCareMinutes ?? null, units = criticalCareUnits(cc);
  const crit = has("99291"), critExtra = has("99292");
  if (f && units.first && !crit && f.criticalIllness)
    add({
      rule: "CRITICAL_UNBILLED", severity: "REVENUE", title: `${cc} minutes of critical care, not billed`, currentCode: visit?.code, suggestedCode: "99291", deltaCents: fee("99291") - (visit ? fee(visit.code) : 0),
      message: `You documented ${cc} minutes of critical care on a critically ill patient. That supports 99291${visit ? ` in place of ${visit.code}` : ""}. Bill both only if the visit was earlier and separate.`, evidence: critQuotes(x),
    });
  if (crit && f && !units.first)
    add({ rule: "CRITICAL_SHORT", severity: "BLOCK", title: "99291 needs at least 30 documented minutes", message: cc ? `You documented ${cc} minutes. Under 30, bill the visit instead.` : "Dictate your critical care time, not counting procedures, or bill the visit instead.", currentCode: "99291", suggestedCode: supportedVisit(f, x.visit).code });
  if (f && crit && units.first && (critExtra?.units ?? 0) < units.extra)
    add({ rule: "CRITICAL_EXTRA", severity: "REVENUE", title: `${cc} minutes supports ${units.extra} more critical care unit${units.extra > 1 ? "s" : ""}`, message: `99291 covers the first 74 minutes. The rest supports 99292 x${units.extra}.`, suggestedCode: "99292", deltaCents: fee("99292") * (units.extra - (critExtra?.units ?? 0)), evidence: critQuotes(x) });
  if (critExtra && (!crit || (f && critExtra.units > units.extra)))
    add({ rule: "CRITICAL_EXTRA_UNSUPPORTED", severity: "BLOCK", title: "99292 is more than your time supports", message: "Medicare counts the first extra unit at 104 minutes. Remove it or document the time.", currentCode: "99292", remove: true });

  // Visit level against the documentation
  if (visit && f) {
    const fam = EM_FAMILY[visit.code];
    const s = supportedVisit(f, fam);
    if (s.code > visit.code && !(units.first && !crit && f.criticalIllness)) {
      const d = fee(s.code) - fee(visit.code);
      add({ rule: "UNDERCODED", severity: "REVENUE", title: `Your note supports ${s.code}, not ${visit.code}`, message: `${s.why}.`, currentCode: visit.code, suggestedCode: s.code, deltaCents: d, evidence: levelQuotes(s) });
    } else if (s.code < visit.code) {
      const gap = fam === "DISCHARGE" ? (f.totalMinutes ? `You documented ${f.totalMinutes} minutes. 99239 needs more than 30.` : "99239 needs more than 30 minutes, stated in the note.")
        : `The note reads as ${LEVEL_NAME[s.mdm.level]} complexity. Problems: ${LEVEL_NAME[s.mdm.problems.level]}. Data: ${LEVEL_NAME[s.mdm.data.level]}. Risk: ${LEVEL_NAME[s.mdm.risk.level]}. Two of three must reach the level you billed${f.totalMinutes ? `, and ${f.totalMinutes} minutes does not get there by time` : ""}.`;
      add({ rule: "OVERCODED", severity: fam === "DISCHARGE" ? "BLOCK" : "WARN", title: `${visit.code} is higher than your note supports`, message: gap, currentCode: visit.code, suggestedCode: s.code, deltaCents: fee(s.code) - fee(visit.code) });
    }
    if (x.visit === "SAMEDAY" && fam !== "SAMEDAY") {
      const to = supportedVisit(f, "SAMEDAY").code;
      add({ rule: "SAME_DAY_STAY", severity: "WARN", title: "Admitted and discharged the same day", message: "If the stay was at least 8 hours with two separate visits, one same-day code replaces the admit and discharge codes.", currentCode: visit.code, suggestedCode: to, deltaCents: fee(to) - fee(visit.code) });
    }
  }
  if (visit?.code === "99239" && !f) add({ rule: "DISCHARGE_TIME", severity: "BLOCK", title: "State your discharge time", message: "99239 needs more than 30 minutes, stated in the note. Dictate it or use 99238.", currentCode: "99239", suggestedCode: "99238", deltaCents: fee("99238") - fee("99239") });
  if (!f && cpt.length) add({ rule: "NO_NOTE", severity: "INFO", title: "No dictation, so the level is unchecked", message: "Make sure your hospital note supports this code. A 30 second dictation lets us check it." });

  // Modifiers
  const visitLike = [...em, ...(crit ? [crit] : [])];
  const procs = cpt.filter((l) => !(l.code in EM_FAMILY));
  const small = procs.filter((l) => !DIALYSIS.has(l.code) && [0, 10].includes(x.info(l.code)?.globalDays ?? -1));
  const major = procs.filter((l) => x.info(l.code)?.globalDays === 90), dial = procs.filter((l) => DIALYSIS.has(l.code));
  for (const v of visitLike) {
    if (small.length && !v.modifiers.includes("25"))
      add({ rule: "MOD_25", severity: "WARN", title: `${v.code} needs -25 next to ${small.map((l) => l.code).join(", ")}`, message: "Without it the visit is folded into the procedure and not paid. Add it if the visit was separate work beyond deciding on the procedure.", currentCode: v.code, suggestedModifier: "25" });
    else if (dial.length && !v.modifiers.includes("25"))
      add({ rule: "MOD_25_DIALYSIS", severity: "WARN", title: `${v.code} on a dialysis day`, message: "The dialysis code already covers kidney-related evaluation. Add -25 only if this visit was for an unrelated problem. Otherwise remove the visit.", currentCode: v.code, suggestedModifier: "25" });
    if (major.length && !v.modifiers.includes("57"))
      add({ rule: "MOD_57", severity: "WARN", title: `${v.code} needs -57 next to ${major.map((l) => l.code).join(", ")}`, message: "Add it if this is the visit where you decided on surgery. Otherwise the visit is part of the surgical package.", currentCode: v.code, suggestedModifier: "57" });
  }
  if (crit && em.length && !em[0].modifiers.includes("25") && !small.length)
    add({ rule: "MOD_25", severity: "WARN", title: `${em[0].code} needs -25 next to 99291`, message: "Add it only if the visit came earlier in the day, before the patient became critically ill, and the note shows that.", currentCode: em[0].code, suggestedModifier: "25" });
  for (const l of cpt) if (NEEDS_26.has(l.code) && !l.modifiers.includes("26"))
    add({ rule: "MOD_26", severity: "WARN", title: `${l.code} needs -26 in the hospital`, message: "The hospital bills for the machine. -26 says you are billing only for the reading.", currentCode: l.code, suggestedModifier: "26" });
  if (f?.resident) for (const l of [...em, ...small, ...major]) if (!l.modifiers.includes("GC")) {
    if (f.teachingStatement) add({ rule: "MOD_GC", severity: "WARN", title: `${l.code} needs -GC`, message: "A resident took part and you documented your own role. Medicare needs -GC on teaching physician claims.", currentCode: l.code, suggestedModifier: "GC" });
    else { add({ rule: "NO_TEACHING_STATEMENT", severity: "WARN", title: "Resident named, but not your own part", message: "To bill, the note must say that you saw the patient yourself and took part in the plan. Add that if it is true.", currentCode: l.code }); break; }
  }

  for (const e of EDITS) {
    const a = has(e.column1), b = has(e.column2);
    if (!a || !b || b.modifiers.some((m) => ["59", "XE", "XS", "XP", "XU"].includes(m))) continue;
    add(e.modifier
      ? { rule: "BUNDLED", severity: "WARN", title: `${b.code} is bundled into ${a.code}`, message: `${e.why} Add -59 if that is what happened. Otherwise remove ${b.code}.`, currentCode: b.code, suggestedModifier: "59" }
      : { rule: "BUNDLED_ALWAYS", severity: "BLOCK", title: `${b.code} can't be billed with ${a.code}`, message: e.why, currentCode: b.code, remove: true, deltaCents: -fee(b.code) });
  }

  // Diagnoses
  for (const l of dx) {
    const hint = x.info(l.code)?.hint;
    if (hint) add({ rule: "UNSPECIFIED", severity: /side|limb|right or left/i.test(hint) ? "WARN" : "INFO", title: `${l.code} could be more specific`, message: hint, currentCode: l.code });
    if (f?.diagnoses.some((d) => d.code === l.code && d.uncertain))
      add({ rule: "UNCERTAIN", severity: "WARN", title: `${l.code} was described as uncertain`, message: "Physician claims can't use possible, probable or suspected diagnoses. Code the symptom until it is confirmed.", currentCode: l.code, remove: true });
  }
  const any = (...p: string[]) => dx.some((l) => p.some((q) => l.code.startsWith(q)));
  if (any("I10") && (any("I50") || any("N18"))) {
    const to = any("I50") && any("N18") ? "I13.0" : any("I50") ? "I11.0" : any("N18.5", "N18.6") ? "I12.0" : "I12.9";
    add({ rule: "HTN_COMBO", severity: "WARN", title: `Use ${to} in place of I10`, message: "ICD-10 assumes high blood pressure is linked to heart failure and kidney disease, so they are coded together unless you say they are unrelated.", currentCode: "I10", suggestedCode: to });
  }
  if (f && x.copied) {
    const said = new Set(f.diagnoses.map((d) => d.code));
    const quiet = dx.filter((l) => l.source === "COPY" && !said.has(l.code));
    if (quiet.length) add({ rule: "CARRIED_OVER", severity: "WARN", title: `${quiet.length} diagnos${quiet.length > 1 ? "es" : "is"} carried over, not mentioned today`, message: `${quiet.map((l) => l.code).join(", ")}. Keep only what you assessed or treated today.` });
  }
  return out;
}

const levelQuotes = (s: ReturnType<typeof supportedVisit>) =>
  s.method === "TIME" ? [] : [...new Set([...s.mdm.problems.quotes, ...s.mdm.risk.quotes, ...s.mdm.data.quotes])].slice(0, 4);
const critQuotes = (x: AuditInput) => (x.transcript?.match(/[^.!?]*critical care[^.!?]*/gi) ?? []).map((s) => s.trim()).slice(0, 2);

export const fingerprint = (f: Finding) => [f.rule, f.currentCode, f.suggestedCode, f.suggestedModifier, f.rule === "CARRIED_OVER" ? f.message : ""].filter(Boolean).join("|");
