import type { Facts } from "./facts";

/**
 * Hospital E/M levelling under the 2023 AMA/CMS framework.
 * The level is set by medical decision making (two of three elements) or by total time on the date,
 * whichever supports the higher code. Pure and deterministic: no AI in this file.
 */
export type Level = 0 | 1 | 2 | 3;
export const LEVEL_NAME = ["straightforward", "low", "moderate", "high"] as const;
export type Visit = "INITIAL" | "SUBSEQUENT" | "DISCHARGE" | "SAMEDAY";

const TIME: Record<"INITIAL" | "SUBSEQUENT" | "SAMEDAY", [string, number][]> = {
  INITIAL: [["99223", 75], ["99222", 55], ["99221", 40]],
  SUBSEQUENT: [["99233", 50], ["99232", 35], ["99231", 25]],
  SAMEDAY: [["99236", 85], ["99235", 70], ["99234", 45]],
};
const BY_LEVEL: Record<"INITIAL" | "SUBSEQUENT" | "SAMEDAY", [string, string, string, string]> = {
  INITIAL: ["99221", "99221", "99222", "99223"],
  SUBSEQUENT: ["99231", "99231", "99232", "99233"],
  SAMEDAY: ["99234", "99234", "99235", "99236"],
};
export const EM_FAMILY: Record<string, Visit> = {
  "99221": "INITIAL", "99222": "INITIAL", "99223": "INITIAL", "99231": "SUBSEQUENT", "99232": "SUBSEQUENT", "99233": "SUBSEQUENT",
  "99234": "SAMEDAY", "99235": "SAMEDAY", "99236": "SAMEDAY", "99238": "DISCHARGE", "99239": "DISCHARGE",
};

export type Element = { level: Level; why: string; quotes: string[] };
export type Mdm = { problems: Element; data: Element; risk: Element; level: Level };

const uniq = (xs: string[]) => [...new Set(xs)];
const quotes = (xs: { quote: string }[]) => uniq(xs.map((x) => x.quote)).slice(0, 4);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function assessMdm(f: Facts): Mdm {
  const dx = f.diagnoses;
  const pick = (...s: string[]) => dx.filter((d) => s.includes(d.status));
  let problems: Element;
  const high = pick("life_threat", "severe_exacerbation");
  const flare = pick("exacerbation"), systemic = pick("acute_systemic"), stable = pick("stable_chronic"), simple = pick("acute_uncomplicated"), minor = pick("minor");
  if (high.length) problems = { level: 3, why: `${plural(high.length, "problem")} that threatens life or function, or is severely worse`, quotes: quotes(high) };
  else if (flare.length || systemic.length || stable.length >= 2) {
    const why = flare.length ? `${plural(flare.length, "chronic illness", "chronic illnesses")} flaring` : systemic.length ? `${plural(systemic.length, "acute illness", "acute illnesses")} affecting the whole body` : `${stable.length} stable chronic illnesses`;
    problems = { level: 2, why, quotes: quotes(flare.length ? [...flare, ...systemic] : systemic.length ? systemic : stable) };
  } else if (stable.length || simple.length || minor.length >= 2) problems = { level: 1, why: "One stable or uncomplicated problem", quotes: quotes([...stable, ...simple, ...minor]) };
  else problems = { level: 0, why: dx.length ? "Minor problem only" : "No problem named", quotes: quotes(dx) };

  const d = (k: string) => f.data.filter((x) => x.kind === k);
  const tests = uniq(d("test").map((t) => t.item.toLowerCase())), notes = uniq(d("external_note").map((t) => t.item.toLowerCase()));
  const historian = d("independent_historian"), interp = d("independent_interpretation"), talk = d("external_discussion");
  // A study you interpreted yourself counts once, as the interpretation, not again as a reviewed test.
  const interpreted = new Set(interp.map((i) => i.item.toLowerCase()));
  const countable = tests.filter((t) => !interpreted.has(t)).length + notes.length;
  const cat1 = countable + (historian.length ? 1 : 0) >= 3;
  const cats = [cat1, interp.length > 0, talk.length > 0].filter(Boolean).length;
  const dataLevel: Level = cats >= 2 ? 3 : cats === 1 ? 2 : countable >= 2 || historian.length ? 1 : 0;
  const parts = [countable && plural(countable, "test or note", "tests or notes"), historian.length && "history from someone else", interp.length && "your own read of a study", talk.length && "discussion with another clinician"].filter(Boolean);
  const data: Element = { level: dataLevel, why: parts.length ? `Used ${parts.join(", ")}` : "No tests, notes or discussions named", quotes: quotes(f.data) };

  const HIGH_RISK: Record<string, string> = {
    toxicity_monitoring: "Drug that needs close monitoring for toxicity", parenteral_controlled: "IV controlled substance",
    escalate_care: "Decision to escalate hospital care", dnr_deescalate: "Decision to limit care because of poor prognosis",
    emergency_major_surgery: "Emergency major surgery decision", elective_major_surgery_risk: "Major surgery decision with patient risk factors",
  };
  const MOD_RISK: Record<string, string> = { prescription_drug: "Prescription drug management", elective_major_surgery: "Major surgery decision", sdoh: "Social factors limiting treatment" };
  const hr = f.risk.filter((r) => r.kind in HIGH_RISK), mr = f.risk.filter((r) => r.kind in MOD_RISK);
  const risk: Element = hr.length ? { level: 3, why: uniq(hr.map((r) => HIGH_RISK[r.kind])).join("; "), quotes: quotes(hr) }
    : mr.length ? { level: 2, why: uniq(mr.map((r) => MOD_RISK[r.kind])).join("; "), quotes: quotes(mr) }
    : { level: dx.length ? 1 : 0, why: "No drug or procedure decision named", quotes: [] };

  // Two of three elements must meet the level, so the level is the middle value.
  const level = [problems.level, data.level, risk.level].sort((a, b) => a - b)[1] as Level;
  return { problems, data, risk, level };
}

export type Support = { code: string; method: "MDM" | "TIME"; why: string; mdm: Mdm; timeCode: string | null; mdmCode: string | null };

export function supportedVisit(f: Facts, visit: Visit): Support {
  const mdm = assessMdm(f);
  if (visit === "DISCHARGE") {
    const long = (f.totalMinutes ?? 0) > 30;
    return {
      code: long ? "99239" : "99238", method: "TIME", mdm, timeCode: null, mdmCode: null,
      why: long ? `${f.totalMinutes} minutes documented on discharge day, over the 30 minute line` : f.totalMinutes ? `${f.totalMinutes} minutes documented, not over 30` : "No discharge time stated, so the shorter code applies",
    };
  }
  const mdmCode = BY_LEVEL[visit][mdm.level];
  const t = f.totalMinutes;
  const timeCode = t === null ? null : (TIME[visit].find(([, min]) => t >= min)?.[0] ?? null);
  if (timeCode && timeCode > mdmCode) {
    const min = TIME[visit].find(([c]) => c === timeCode)![1];
    return { code: timeCode, method: "TIME", mdm, timeCode, mdmCode, why: `${t} minutes total today meets the ${min} minute mark for ${timeCode}` };
  }
  const el = ([["Problems", mdm.problems], ["Data", mdm.data], ["Risk", mdm.risk]] as const).filter(([, e]) => e.level >= mdm.level).slice(0, 3);
  return { code: mdmCode, method: "MDM", mdm, timeCode, mdmCode, why: `${LEVEL_NAME[mdm.level][0].toUpperCase()}${LEVEL_NAME[mdm.level].slice(1)} complexity. ${el.map(([n, e]) => `${n}: ${e.why}`).join(". ")}` };
}

/** Units of critical care. 99292 follows the CMS rule: the first extra unit needs 104 minutes, not 75. */
export function criticalCareUnits(min: number | null) {
  if (min === null || min < 30) return { first: 0, extra: 0 };
  return { first: 1, extra: min >= 104 ? Math.floor((min - 74) / 30) : 0 };
}
