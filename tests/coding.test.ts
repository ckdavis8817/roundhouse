import { describe, expect, it } from "vitest";
import { CPT, ICD } from "../prisma/codes";
import { readDictation } from "@/lib/ai/local";
import { audit, type AuditInput, type Line } from "@/lib/coding/auditor";
import { groundFacts } from "@/lib/coding/facts";
import { criticalCareUnits, supportedVisit } from "@/lib/coding/mdm";
import { propose } from "@/lib/coding/propose";

const GABLE = "Room 412, Mrs. Gable, day 3 for acute on chronic systolic heart failure and pneumonia. Lungs clearer, diuresed 1.5 liters, switching IV Lasix to PO, plan discharge tomorrow. Spent 35 minutes total including chart review.";
const VANC = "Day 2 for acute hypoxic respiratory failure and MRSA pneumonia. Still on 6 liters. Continue vancomycin, following troughs and creatinine for toxicity.";
const map = new Map<string, any>([
  ...ICD.map((r) => [r[0], { label: r[1], feeCents: 0, globalDays: null, hint: r[4]?.hint ?? null, family: r[4]?.fam ?? null, acuity: r[4]?.ac ?? 1 }] as const),
  ...CPT.map((r) => [r[0], { label: r[1], feeCents: r[4] * 100, globalDays: r[6] ?? null, hint: null, family: r[7] ?? null, acuity: 1 }] as const),
]);
const info = (c: string) => map.get(c);
const L = (code: string, ...modifiers: string[]): Line => ({ kind: /^\d/.test(code) ? "CPT" : "ICD10", code, modifiers, units: 1, source: "PROVIDER" });
const run = (lines: Line[], t: string | null, over: Partial<AuditInput> = {}) =>
  audit({ lines, facts: t ? readDictation(t) : null, transcript: t, priorTranscript: null, visit: "SUBSEQUENT", copied: false, evolved: false, priorInitial: false, partnerVisitToday: null, info, ...over });
const rules = (f: ReturnType<typeof run>) => f.map((x) => x.rule);

describe("reading a dictation", () => {
  it("reads the heart failure and pneumonia example", () => {
    const f = readDictation(GABLE);
    expect(f.diagnoses.map((d) => d.code)).toEqual(["I50.23", "J18.9"]);
    expect(f.totalMinutes).toBe(35);
    expect(f.dischargeToday).toBe(false);
    expect(f.risk.map((r) => r.kind)).toEqual(["prescription_drug"]);
    expect(f.soap.plan).toContain("Spent 35 minutes");
    expect(f.soap.objective).toBe("Lungs clearer, diuresed 1.5 liters.");
    expect(f.soap.plan).toContain("Switching IV Lasix to PO, plan discharge tomorrow.");
  });
  it("skips negated and historical problems, and marks uncertain ones", () => {
    const f = readDictation("No pneumonia on imaging. History of stroke. Possible pulmonary embolism. UTI improving.");
    expect(f.diagnoses.map((d) => [d.code, d.uncertain])).toEqual([["I26.99", true], ["N39.0", false]]);
  });
  it("understands spoken times", () => {
    expect(readDictation("Critically ill with septic shock on pressors. Critical care time forty-five minutes.").criticalCareMinutes).toBe(45);
    expect(readDictation("Total time was fifty minutes.").totalMinutes).toBe(50);
  });
  it("tells discharge today from discharge tomorrow", () => {
    expect(readDictation("Discharging home today. Spent 40 minutes on discharge.").dischargeToday).toBe(true);
    expect(readDictation("Hopeful for discharge home tomorrow.").dischargeToday).toBe(false);
  });
  it("throws away quotes that are not in the dictation", () => {
    const f = readDictation(GABLE);
    f.risk.push({ kind: "toxicity_monitoring", quote: "vancomycin trough daily" });
    f.totalMinutes = 80;
    const g = groundFacts(f, GABLE);
    expect(g.dropped).toBe(2);
    expect(g.facts.risk).toHaveLength(1);
    expect(g.facts.totalMinutes).toBeNull();
    expect(g.facts.diagnoses).toHaveLength(2);
  });
});

describe("visit level", () => {
  it("supports 99232, not 99233, for flares plus IV-to-oral diuretic", () => expect(supportedVisit(readDictation(GABLE), "SUBSEQUENT").code).toBe("99232"));
  it("supports 99233 for a life-threatening problem plus toxicity monitoring", () => {
    const s = supportedVisit(readDictation(VANC), "SUBSEQUENT");
    expect([s.code, s.method]).toEqual(["99233", "MDM"]);
  });
  it("uses time when time supports more", () => expect(supportedVisit(readDictation("Stable hypertension. Spent 52 minutes total."), "SUBSEQUENT")).toMatchObject({ code: "99233", method: "TIME" }));
  it("does not round time up", () => expect(supportedVisit(readDictation("Stable hypertension. Spent 49 minutes total."), "SUBSEQUENT").code).toBe("99232"));
  it("needs strictly more than 30 minutes for 99239", () => {
    expect(supportedVisit(readDictation("Spent 30 minutes on discharge."), "DISCHARGE").code).toBe("99238");
    expect(supportedVisit(readDictation("Spent 31 minutes on discharge."), "DISCHARGE").code).toBe("99239");
  });
  it("follows the CMS critical care thresholds", () => {
    expect([29, 30, 74, 103, 104, 134].map((m) => Object.values(criticalCareUnits(m)))).toEqual([[0, 0], [1, 0], [1, 0], [1, 0], [1, 1], [1, 2]]);
  });
  it("ranks diagnoses sickest first", () => expect(propose(readDictation("UTI with septic shock on levophed. Hypertension."), "SUBSEQUENT", info).codes.filter((c) => c.kind === "ICD10")[0].code).toBe("R65.21"));
});

describe("audit", () => {
  it("raises an upgrade with the dollar difference", () => {
    const u = run([L("99232"), L("J96.01")], VANC).find((f) => f.rule === "UNDERCODED")!;
    expect(u).toMatchObject({ suggestedCode: "99233", deltaCents: 3800 });
    expect(u.evidence.length).toBeGreaterThan(0);
  });
  it("does not push the example visit to 99233", () => expect(rules(run([L("99232"), L("I50.23"), L("J18.9")], GABLE))).not.toContain("UNDERCODED"));
  it("flags overcoding as readily as undercoding", () => expect(run([L("99233"), L("I50.23")], GABLE).find((f) => f.rule === "OVERCODED")).toMatchObject({ suggestedCode: "99232", deltaCents: -3800 }));
  it("finds unbilled critical care", () => {
    const f = run([L("99233"), L("R65.21")], "Critically ill with septic shock on levophed. 45 minutes of critical care time.");
    expect(f.find((x) => x.rule === "CRITICAL_UNBILLED")).toMatchObject({ currentCode: "99233", suggestedCode: "99291" });
  });
  it("blocks 99291 under 30 minutes", () => expect(run([L("99291"), L("R65.21")], "Critically ill with septic shock. 25 minutes of critical care.").find((f) => f.rule === "CRITICAL_SHORT")?.severity).toBe("BLOCK"));
  it("asks for -25, -26, -57, -59 and -GC", () => {
    expect(run([L("99232"), L("36556"), L("J18.9")], null).find((f) => f.rule === "MOD_25")?.suggestedModifier).toBe("25");
    expect(rules(run([L("99232", "25"), L("36556"), L("J18.9")], null))).not.toContain("MOD_25");
    expect(rules(run([L("93306"), L("I50.23")], null))).toContain("MOD_26");
    expect(rules(run([L("99223"), L("47562"), L("K80.00")], null))).toContain("MOD_57");
    expect(run([L("32555"), L("32554"), L("J90")], null).find((f) => f.rule === "BUNDLED")).toMatchObject({ currentCode: "32554", suggestedModifier: "59" });
    expect(rules(run([L("99232"), L("J18.9")], "Pneumonia improving. Seen with the resident. I saw and examined the patient and agree with the plan. Continue ceftriaxone."))).toContain("MOD_GC");
    expect(rules(run([L("99232"), L("J18.9")], "Pneumonia improving. Seen by the resident. Continue ceftriaxone."))).toContain("NO_TEACHING_STATEMENT");
  });
  it("blocks a copied visit until it is updated", () => {
    expect(run([L("99232"), L("I50.23")], null, { copied: true }).find((f) => f.rule === "STALE_COPY")?.severity).toBe("BLOCK");
    expect(rules(run([L("99232"), L("I50.23")], GABLE, { copied: true, evolved: true, priorTranscript: GABLE }))).toContain("CLONED_NOTE");
  });
  it("links hypertension to heart failure and kidney disease", () => expect(run([L("99232"), L("I10"), L("I50.23"), L("N18.4")], null).find((f) => f.rule === "HTN_COMBO")?.suggestedCode).toBe("I13.0"));
  it("asks which side", () => expect(run([L("99222"), L("S72.009A")], null).find((f) => f.rule === "UNSPECIFIED")?.severity).toBe("WARN"));
});

describe("dictionary", () => {
  it("has 100+ unique codes in valid shapes", () => {
    const all = [...ICD.map((r) => r[0]), ...CPT.map((r) => r[0])];
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(150);
    for (const r of ICD) expect(r[0]).toMatch(/^[A-Z]\d[0-9A-Z](\.[0-9A-Z]{1,4})?$/);
    for (const r of CPT) expect(r[0]).toMatch(/^\d{5}$/);
  });
});
