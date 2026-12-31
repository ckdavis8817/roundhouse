import type { Facts } from "./facts";
import { criticalCareUnits, LEVEL_NAME, supportedVisit, type Visit } from "./mdm";

export type ProposedCode = { code: string; kind: "ICD10" | "CPT"; label: string; units: number; evidence: string; note?: string };
export type Proposal = {
  visit: Visit;
  codes: ProposedCode[];
  level: { code: string; method: "MDM" | "TIME"; why: string; elements: { name: string; level: string; why: string }[]; minutes: number | null };
  uncertain: { code: string; label: string; quote: string }[];
  dropped: number;
};

export function propose(f: Facts, visit: Visit, info: (c: string) => { label: string; acuity: number } | undefined, dropped = 0): Proposal {
  const s = supportedVisit(f, visit);
  const units = criticalCareUnits(f.criticalCareMinutes);
  const cpt: ProposedCode[] = units.first && f.criticalIllness
    ? [{ code: "99291", kind: "CPT", label: info("99291")?.label ?? "", units: 1, evidence: `${f.criticalCareMinutes} minutes of critical care` },
       ...(units.extra ? [{ code: "99292", kind: "CPT" as const, label: info("99292")?.label ?? "", units: units.extra, evidence: `${f.criticalCareMinutes} minutes of critical care` }] : [])]
    : [{ code: s.code, kind: "CPT", label: info(s.code)?.label ?? "", units: 1, evidence: s.why }];
  for (const p of f.procedures) { const i = info(p.code); if (i) cpt.push({ code: p.code, kind: "CPT", label: i.label, units: 1, evidence: p.quote }); }
  // Sickest first. Codes outside the dictionary are dropped rather than trusted.
  const known = f.diagnoses.flatMap((d) => { const i = info(d.code); return i ? [{ ...d, label: i.label, acuity: i.acuity }] : []; });
  const dx: ProposedCode[] = known.filter((d) => !d.uncertain).sort((a, b) => b.acuity - a.acuity).slice(0, 12)
    .map((d) => ({ code: d.code, kind: "ICD10", label: d.label, units: 1, evidence: d.quote }));
  return {
    visit, codes: [...cpt, ...dx], dropped: dropped + (f.diagnoses.length - known.length),
    level: {
      code: s.code, method: s.method, why: s.why, minutes: f.totalMinutes,
      elements: visit === "DISCHARGE" ? [] : ([["Problems", s.mdm.problems], ["Data", s.mdm.data], ["Risk", s.mdm.risk]] as const).map(([name, e]) => ({ name, level: LEVEL_NAME[e.level], why: e.why })),
    },
    uncertain: known.filter((d) => d.uncertain).map((d) => ({ code: d.code, label: d.label, quote: d.quote })),
  };
}
