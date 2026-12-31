import { z } from "zod";

/**
 * What an engine is allowed to say about a dictation. Engines read; they never pick the visit level.
 * Each fact carries a quote, and any quote that is not in the dictation is thrown away (see `groundFacts`).
 */
export const PROBLEM_STATUS = ["life_threat", "severe_exacerbation", "exacerbation", "acute_systemic", "acute_uncomplicated", "stable_chronic", "minor"] as const;
export const RISK_KIND = [
  "toxicity_monitoring", "parenteral_controlled", "escalate_care", "dnr_deescalate", "emergency_major_surgery", "elective_major_surgery_risk",
  "prescription_drug", "elective_major_surgery", "sdoh",
] as const;
export const DATA_KIND = ["test", "external_note", "independent_historian", "independent_interpretation", "external_discussion"] as const;

export const FactsSchema = z.object({
  soap: z.object({ subjective: z.string(), objective: z.string(), assessment: z.string(), plan: z.string() }),
  diagnoses: z.array(z.object({
    code: z.string().describe("ICD-10-CM code, with the decimal point"),
    status: z.enum(PROBLEM_STATUS),
    uncertain: z.boolean().describe("true when stated as possible, probable, suspected or rule-out"),
    quote: z.string(),
  })),
  risk: z.array(z.object({ kind: z.enum(RISK_KIND), quote: z.string() })),
  data: z.array(z.object({ kind: z.enum(DATA_KIND), item: z.string().describe("the specific test, source or person"), quote: z.string() })),
  procedures: z.array(z.object({ code: z.string().describe("CPT code"), quote: z.string() })),
  totalMinutes: z.number().nullable().describe("total visit time the clinician stated for today, or null"),
  criticalCareMinutes: z.number().nullable().describe("critical care time the clinician stated, or null"),
  dischargeToday: z.boolean(),
  criticalIllness: z.boolean().describe("the clinician described organ failure or critical illness being actively managed"),
  resident: z.boolean(),
  teachingStatement: z.boolean().describe("the clinician said they saw the patient themselves and took part in the plan"),
});
export type Facts = z.infer<typeof FactsSchema>;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Drop anything the dictation does not actually say. Protects against invented evidence. */
export function groundFacts(f: Facts, transcript: string): { facts: Facts; dropped: number } {
  const hay = ` ${norm(normalizeSpokenMinutes(transcript))} `;
  let dropped = 0;
  const ok = (x: { quote: string }) => {
    const q = norm(normalizeSpokenMinutes(x.quote));
    const good = q.length > 1 && hay.includes(` ${q} `);
    if (!good) dropped++;
    return good;
  };
  const minutesSaid = (n: number | null) => {
    if (n === null) return null;
    if (hay.includes(` ${n} `)) return n;
    dropped++;
    return null;
  };
  const facts: Facts = {
      ...f,
      diagnoses: f.diagnoses.filter(ok), risk: f.risk.filter(ok), data: f.data.filter(ok), procedures: f.procedures.filter(ok),
      totalMinutes: minutesSaid(f.totalMinutes), criticalCareMinutes: minutesSaid(f.criticalCareMinutes),
  };
  return { facts, dropped };
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "thirty-five minutes" -> "35 minutes", so spoken times are found and quoted the same way. */
export function normalizeSpokenMinutes(t: string) {
  const ones = ONES.join("|"), tens = Object.keys(TENS).join("|");
  return t.replace(new RegExp(`\\b(?:(${tens})(?:[- ](${ones}))?|(${ones}))(?=[ -]+min)`, "gi"), (_m, ten, one, solo) =>
    String(solo ? ONES.indexOf(solo.toLowerCase()) : TENS[ten.toLowerCase()] + (one ? ONES.indexOf(one.toLowerCase()) : 0)));
}
