import { normalizeSpokenMinutes, type Facts } from "../coding/facts";
import { ICD } from "../../../prisma/codes";

/**
 * Built-in reader. Runs on this server with no network, so it works before any vendor contract exists.
 * It matches phrases; it does not understand language. It is meant to miss rather than to guess.
 */
const DX: [code: string, re: RegExp][] = [
  ["I50.43", /acute on chronic (combined|systolic and diastolic) (chf|(congestive )?heart failure)/],
  ["I50.23", /(acute on chronic (systolic|hfref)( (chf|(congestive )?heart failure))?|hfref (exacerbation|flare))/],
  ["I50.33", /(acute on chronic (diastolic|hfpef)( (chf|(congestive )?heart failure))?|hfpef (exacerbation|flare))/],
  ["I50.21", /acute systolic (chf|(congestive )?heart failure)/],
  ["I50.31", /acute diastolic (chf|(congestive )?heart failure)/],
  ["I50.22", /(chronic |stable )?(systolic (chf|(congestive )?heart failure)|hfref)/],
  ["I50.32", /(chronic |stable )?(diastolic (chf|(congestive )?heart failure)|hfpef)/],
  ["I50.9", /\b(chf|heart failure)\b/],
  ["J96.21", /acute on chronic (hypoxic|hypoxemic) (respiratory|resp) failure/],
  ["J96.02", /(acute )?(hypercapnic|hypercarbic) (respiratory|resp) failure/],
  ["J96.01", /(acute )?(hypoxic|hypoxemic) (respiratory|resp) failure/],
  ["R65.21", /septic shock/],
  ["A41.01", /mssa (sepsis|bacteremia with sepsis)/], ["A41.51", /e\.? ?coli sepsis/],
  ["R65.20", /severe sepsis/], ["A41.9", /\bsepsis\b|\bseptic\b/],
  ["J15.212", /mrsa (pneumonia|pna)/], ["J69.0", /aspiration (pneumonia|pna)/], ["J15.9", /bacterial (pneumonia|pna)/],
  ["J18.9", /\b(pneumonia|pna)\b/],
  ["J44.1", /(copd (exacerbation|flare)|(acute )?exacerbation of copd|aecopd)/], ["J44.9", /\bcopd\b/],
  ["J45.901", /asthma (exacerbation|flare|attack)/], ["J90", /pleural effusion/], ["J81.0", /(flash|acute) pulmonary edema/],
  ["U07.1", /\bcovid\b/], ["J10.1", /\binfluenza\b/],
  ["I48.0", /paroxysmal (atrial fibrillation|a ?-?fib)/], ["I48.19", /persistent (atrial fibrillation|a ?-?fib)/], ["I48.21", /permanent (atrial fibrillation|a ?-?fib)/],
  ["I48.91", /\b(atrial fibrillation|a ?-?fib)\b/], ["I48.92", /atrial flutter/],
  ["I21.A1", /(type (2|two) (mi|myocardial infarction)|demand ischemia)/], ["I21.4", /\b(nstemi|non[- ]?stemi)\b/], ["I21.3", /\bstemi\b/],
  ["I20.0", /unstable angina/], ["I25.10", /\b(cad|coronary (artery )?disease)\b/],
  ["I16.1", /hypertensive emergency/], ["I16.0", /hypertensive urgency/], ["I10", /\b(hypertension|htn|high blood pressure)\b/],
  ["I47.20", /\b(ventricular tachycardia|v ?-?tach)\b/], ["I44.2", /complete heart block/],
  ["I26.09", /(submassive|massive) (pulmonary embol\w+|pe)\b/], ["I26.99", /pulmonary embol\w+/],
  ["I82.401", /right (leg |lower extremity )?dvt/], ["I82.402", /left (leg |lower extremity )?dvt/], ["I82.409", /\b(dvt|deep vein thrombosis)\b/],
  ["R57.0", /cardiogenic shock/], ["I46.9", /cardiac arrest/], ["I63.9", /\b(ischemic stroke|cva|stroke)\b/], ["G45.9", /\btia\b/],
  ["N17.0", /(acute tubular necrosis|\batn\b)/], ["N17.9", /\b(aki|acute kidney injury|acute renal failure)\b/],
  ["N18.6", /\b(esrd|end[- ]stage renal disease)\b/], ["N18.31", /ckd (stage )?3a/], ["N18.32", /ckd (stage )?3b/], ["N18.30", /ckd (stage )?(3|three)\b/],
  ["N18.4", /ckd (stage )?(4|four)\b/], ["N18.5", /ckd (stage )?(5|five)\b/], ["N18.9", /\b(ckd|chronic kidney disease)\b/],
  ["E87.5", /\bhyperkalemia\b/], ["E87.6", /\bhypokalemia\b/], ["E87.1", /\bhyponatremia\b/], ["E87.0", /\bhypernatremia\b/], ["E87.70", /(volume|fluid) overload/], ["E87.21", /(metabolic|lactic) acidosis/],
  ["E11.10", /\bdka\b|diabetic ketoacidosis/], ["E11.65", /(uncontrolled (type (2|two) )?diabetes|diabetes with hyperglycemia)/], ["E11.9", /\b(type (2|two) diabetes|t2dm|diabetes)\b/],
  ["E16.2", /\bhypoglycemia\b/], ["E03.9", /\bhypothyroid\w*/], ["E78.5", /\b(hyperlipidemia|hld)\b/], ["E43", /severe (protein[- ]calorie )?malnutrition/], ["E86.0", /\bdehydrat\w+/],
  ["N10", /\bpyelonephritis\b/], ["N39.0", /\b(uti|urinary tract infection)\b/], ["A04.72", /\bc\.? ?diff\w*/],
  ["L03.115", /(right (leg|lower extremity|foot) cellulitis|cellulitis of the right (leg|foot))/], ["L03.116", /(left (leg|lower extremity|foot) cellulitis|cellulitis of the left (leg|foot))/], ["L03.90", /\bcellulitis\b/],
  ["D62", /(acute )?blood loss anemia/], ["K92.1", /\bmelena\b/], ["K92.2", /\b(gi|gastrointestinal) bleed\w*/],
  ["K56.609", /\b(sbo|(small )?bowel obstruction)\b/], ["K80.00", /acute cholecystitis with (gall)?stones/], ["K81.0", /acute cholecystitis/], ["K35.80", /\bappendicitis\b/], ["K85.90", /\bpancreatitis\b/],
  ["K76.82", /hepatic encephalopathy/], ["K74.60", /\bcirrhosis\b/], ["R18.8", /\bascites\b/], ["K57.32", /\bdiverticulitis\b/],
  ["S72.001A", /right (hip|femoral neck|femur) fracture/], ["S72.002A", /left (hip|femoral neck|femur) fracture/], ["S72.009A", /\b(hip|femoral neck|femur) fracture/],
  ["L89.153", /stage (3|three) sacral (pressure ulcer|decubitus)/],
  ["G93.41", /(toxic[- ])?metabolic encephalopathy/], ["F10.231", /delirium tremens/], ["F10.230", /alcohol withdrawal/], ["F05", /\bdelirium\b/], ["F03.90", /\bdementia\b/],
  ["R45.851", /suicidal (ideation|thoughts)/], ["F33.2", /severe recurrent (major )?depress\w+/], ["F32.A", /\bdepression\b/], ["F41.1", /generalized anxiety/],
  ["R07.9", /\bchest pain\b/], ["R55", /\bsyncope\b/], ["R50.9", /\bfever\b/],
];
const SYMPTOMS = new Set(["R07.9", "R55", "R50.9"]);
const acuity = new Map(ICD.map((r) => [r[0], r[4]?.ac ?? 1]));
const CHRONIC_FLARE = new Set(["I50.23", "I50.33", "I50.43", "J44.1", "J45.901", "E11.65", "F33.2", "I50.9"]);

const DRUG = "lasix|furosemide|bumex|diure\\w+|antibiotic\\w*|ceftriaxone|zosyn|piperacillin|cefepime|vancomycin|vanc|azithromycin|levofloxacin|doxycycline|meropenem|cefazolin|metoprolol|amiodarone|diltiazem|lisinopril|losartan|heparin|apixaban|eliquis|warfarin|insulin|prednisone|solumedrol|methylprednisolone|steroid\\w*|nebs?|levophed|norepinephrine|pressors?|digoxin|lithium|tacrolimus|aspirin|statin|atorvastatin|kayexalate|lokelma|sertraline|quetiapine|haldol|ativan|lorazepam|librium|thiamine|lactulose|rifaximin|ppi|pantoprazole|octreotide|fluids|drip";
const VERB = "start\\w*|switch\\w*|increas\\w*|decreas\\w*|continu\\w*|titrat\\w*|hold\\w*|held|adjust\\w*|wean\\w*|add\\w*|stop\\w*|chang\\w*|convert\\w*|transition\\w*|on";
const RISK: [Facts["risk"][number]["kind"], RegExp][] = [
  ["toxicity_monitoring", /\b(vancomycin|vanc|gentamicin|tobramycin|amiodarone|digoxin|lithium|tacrolimus|sotalol|dofetilide)\b[^.]*\b(levels?|troughs?|auc|qtc?|toxicity|lfts)\b/],
  ["toxicity_monitoring", /\b(levels?|troughs?|qtc?|toxicity)\b[^.]*\b(vancomycin|vanc|gentamicin|tobramycin|amiodarone|digoxin|lithium|tacrolimus|sotalol|dofetilide)\b/],
  ["parenteral_controlled", /\biv (morphine|dilaudid|hydromorphone|fentanyl|lorazepam|ativan|midazolam|versed|ketamine)\b|\b(fentanyl|morphine|midazolam|ketamine) (drip|infusion|pca)\b/],
  ["escalate_care", /\b(transfer\w*|upgrad\w*|escalat\w*|mov\w*)\b[^.]{0,25}\b(icu|ccu|step ?down|intensive care)\b/],
  ["dnr_deescalate", /\b(made|now|changed to|wants to be|transition\w* to|elected) (dnr|comfort (care|measures)|hospice)\b/],
  ["emergency_major_surgery", /\b(emergent(ly)?|emergency)\b[^.]{0,25}\b(surgery|laparotomy|operat\w+|to the or)\b/],
  ["elective_major_surgery", /\b(plan|schedul\w*|consent\w*)\b[^.]{0,30}\b(surgery|cholecystectomy|hernia repair|hip repair|orif)\b/],
  ["sdoh", /\b(homeless|unhoused|can'?t afford|no insurance|food insecur\w+)\b/],
  ["prescription_drug", new RegExp(`\\b(${VERB})\\b[^.]{0,40}\\b(${DRUG})\\b|\\biv (${DRUG})\\b`)],
];
const TESTS: [string, RegExp][] = [
  ["cbc", /\bcbc\b|white count|\bwbc\b/], ["hemoglobin", /\bhemoglobin\b|\bhgb\b/], ["metabolic panel", /\b[bc]mp\b|metabolic panel/], ["creatinine", /\bcreatinine\b/], ["potassium", /\bpotassium\b/],
  ["sodium", /\bsodium\b/], ["bnp", /\bbnp\b/], ["troponin", /\btroponins?\b/], ["lactate", /\blactate\b/], ["blood cultures", /\bcultures?\b/], ["procalcitonin", /\bprocal\w*/], ["blood gas", /\b(abg|vbg|blood gas)\b/],
  ["inr", /\binr\b/], ["drug level", /\b(trough|drug level)\b/], ["chest x-ray", /chest x-? ?ray|\bcxr\b/], ["ct", /\bct\b/], ["mri", /\bmri\b/], ["echo", /\becho\b/], ["ecg", /\b(ekg|ecg)\b/], ["glucose", /\bglucose\b/], ["urinalysis", /\bua\b|urinalysis/],
];
const PROC: [string, RegExp][] = [
  ["36556", /\b(placed|inserted|put in)\b[^.]*\b(central line|central venous catheter|ij line|triple lumen)\b|central line (placed|placement)/], ["36620", /\b(placed|inserted)\b[^.]*\b(arterial line|art line|a-line)\b/],
  ["31500", /\bintubated (him|her|them|the patient|emergently)|\bi intubated\b/], ["32555", /ultrasound[- ]guided thoracentesis/], ["32554", /\b(did|performed|completed)\b[^.]*\bthoracentesis\b/],
  ["49083", /ultrasound[- ]guided paracentesis/], ["49082", /\b(did|performed|completed)\b[^.]*\bparacentesis\b/], ["62270", /\b(did|performed|completed)\b[^.]*\b(lumbar puncture|lp)\b/],
  ["92960", /\bcardioverted\b/], ["11042", /\bdebrided\b[^.]*\b(subcutaneous|fat)\b/], ["10060", /\b(drained|incision and drainage)\b[^.]*\babscess\b/], ["92950", /\b(performed|ran|did) cpr\b/],
  ["90935", /\bsaw (him|her|them|the patient)[^.]*\b(on|during) (hemo)?dialysis\b/],
];

const NEG = /\b(no|not|denies|without|negative for|ruled out|history of|h\/o|prior|family history)\b[^,;.]*$/;
const UNSURE = /\b(possible|probable|likely|suspect\w*|rule[- ]out|r\/o|concern for|questionable|cannot exclude|can'?t exclude|versus)\b[^,;.]*$/;
const DEFINITE_BREAK = /\b(but|with|has|and)\b[^,;.]*$/;
const BETTER = /\b(resolved|resolving|improving|improved|much better|room air|weaned off)\b/;
const WORSE = /\b(severe|severely|worsening|decompensat\w+|refractory|despite)\b/;

export const sentences = (t: string) => t.replace(/\b(Mr|Mrs|Ms|Dr|vs)\./g, "$1").match(/[^.!?\n]+(?:\.\d[^.!?\n]*)*[.!?]?/g)?.map((s) => s.trim()).filter((s) => /\w/.test(s)) ?? [];

type Section = keyof Facts["soap"];
/** Which part of the note a phrase belongs in, or null when it gives no clue. */
const section = (low: string, named: boolean): Section | null =>
  /\b(spent|total time|minutes)\b/.test(low) ? "plan"
  : /\b(start\w*|switch\w*|continue\w*|plan|hold|stop|titrat\w*|increase|decrease|transition|consult\w*|follow up|recheck|discharg\w*|transfer\w*|wean|placed|ordered|will)\b/.test(low) && !/^(room|bed)/.test(low) ? "plan"
  : named || /^(room|bed)\b/.test(low) ? "assessment"
  : /\b(lungs?|exam|vitals?|bp|heart rate|satting|sats?|oxygen|liters?|afebrile|edema|abdomen|creatinine|potassium|hemoglobin|white count|troponin|lactate|bnp|x-?ray|ct|echo|ekg|ecg|cultures?|urine|incision|alert|trough|diuresed)\b/.test(low) ? "objective"
  : /\b(feels?|reports?|denies|says|complain\w*|states|slept|pain|overnight|tolerat\w*|eating|breathing|wife|daughter|family)\b/.test(low) ? "subjective" : null;

export function readDictation(raw: string): Facts {
  const text = normalizeSpokenMinutes(raw);
  const f: Facts = {
    soap: { subjective: "", objective: "", assessment: "", plan: "" }, diagnoses: [], risk: [], data: [], procedures: [],
    totalMinutes: null, criticalCareMinutes: null, dischargeToday: false, criticalIllness: false, resident: false, teachingStatement: false,
  };
  const soap: Record<keyof Facts["soap"], string[]> = { subjective: [], objective: [], assessment: [], plan: [] };

  for (const s of sentences(text)) {
    const low = s.toLowerCase();
    let masked = low;
    const quote = s.replace(/[.!?]+$/, "");
    let named = false;
    for (const [code, re] of DX) {
      const g = new RegExp(re.source, "g");
      for (let m = g.exec(masked); m; m = g.exec(masked)) {
        const before = masked.slice(0, m.index), after = masked.slice(m.index + m[0].length, m.index + m[0].length + 30);
        // Blank it out (same length) so "heart failure" can't match again inside a longer phrase.
        masked = before + "#".repeat(m[0].length) + masked.slice(m.index + m[0].length);
        if ((NEG.test(before) && !DEFINITE_BREAK.test(before.slice(before.search(NEG) + 3))) || /^\s*(was |is |has been )?(ruled out|negative)/.test(after)) continue;
        if (f.diagnoses.some((d) => d.code === code)) continue;
        const ac = acuity.get(code) ?? 1;
        let status: Facts["diagnoses"][number]["status"] = ac === 3 ? "life_threat" : CHRONIC_FLARE.has(code) ? "exacerbation" : ac === 2 ? "acute_systemic" : "stable_chronic";
        if (SYMPTOMS.has(code)) status = "acute_uncomplicated";
        if (BETTER.test(low) && status === "life_threat") status = "acute_systemic";
        if (WORSE.test(low) && status === "exacerbation" && !BETTER.test(low)) status = "severe_exacerbation";
        f.diagnoses.push({ code, status, uncertain: UNSURE.test(before), quote });
        named = true;
      }
    }

    const cc = low.match(/critical care[^.]*?(\d+)\s*min/) ?? low.match(/(\d+)\s*min\w*[^.]*critical care/);
    if (cc) f.criticalCareMinutes = Number(cc[1]);
    else {
      const t = low.match(/(?:total|spent|visit)[^.]*?(\d+)\s*min/) ?? low.match(/(\d+)\s*min\w*[^.]*\b(total|today|chart review|on discharge)/);
      if (t && !/\b(cpr|procedure)\b/.test(low)) f.totalMinutes = Number(t[1]);
    }
    if (/\bdischarg(e|ing|ed)\b/.test(low) && /\b(home|today|now|to (rehab|snf|a? ?skilled|facility)|discharge summary|on discharge)\b/.test(low) && !/\b(tomorrow|planning|plan(ned)? (for )?discharge|anticipate\w*|likely|hopeful\w*|in \w+ days?)\b/.test(low)) f.dischargeToday = true;
    if (/critically ill|critical care|septic shock|cardiogenic shock|\bpressors?\b|levophed|intubated|respiratory failure/.test(low) && !BETTER.test(low)) f.criticalIllness = true;
    if (/\b(resident|intern)\b/.test(low)) f.resident = true;
    if (/\bi (personally )?(saw|examined|evaluated)\b[^.]*\b(patient|him|her|them|agree|plan)\b/.test(low)) f.teachingStatement = true;

    for (const [kind, re] of RISK) if (re.test(low) && !f.risk.some((r) => r.kind === kind)) f.risk.push({ kind, quote });
    for (const [code, re] of PROC) if (re.test(low) && !f.procedures.some((p) => p.code === code)) f.procedures.push({ code, quote });
    const mine = /\b(i|personally|independently|my own)\b[^.]{0,30}\b(read|reviewed|interpret\w*|looked at)\b/.test(low);
    for (const [item, re] of TESTS) if (re.test(low) && !f.data.some((d) => d.item === item))
      f.data.push({ kind: mine && ["chest x-ray", "ct", "mri", "echo", "ecg"].includes(item) ? "independent_interpretation" : "test", item, quote });
    const talk = low.match(/\b(discussed|spoke|talked|reviewed|touched base)\b[^.]*\bwith (the )?(cardiology|nephrology|surgery|pulm\w*|critical care|infectious disease|id|neurology|gi|gastroenterology|psychiatry|hospitalist|oncology|radiology|dr \w+)\b/);
    if (talk) f.data.push({ kind: "external_discussion", item: talk[3], quote });
    const hist = low.match(/\b(per|from|history from|according to) (the |his |her |their )?(wife|husband|spouse|daughter|son|family|mother|father|caregiver|ems|nursing home)\b/);
    if (hist) f.data.push({ kind: "independent_historian", item: hist[3], quote });
    const ext = low.match(/\breviewed\b[^.]*\b(outside|outpatient|prior hospital|transfer|clinic) (records?|notes?)\b/);
    if (ext) f.data.push({ kind: "external_note", item: ext[1], quote });

    // "Lungs clearer, switching to oral Lasix" is a finding and a plan. File each part where it belongs, in the doctor's own words.
    const whole = named || /^(room|bed)\b/.test(low) || /\b(spent|total time|minutes)\b/.test(low);
    const filed: { to: Section; text: string }[] = [];
    for (const part of whole ? [s] : s.replace(/[.!?]+$/, "").split(/,\s+/)) {
      const last = filed.at(-1), to = section(part.toLowerCase(), named) ?? last?.to ?? "assessment";
      if (last?.to === to) last.text += `, ${part}`; else filed.push({ to, text: part });
    }
    for (const x of filed) soap[x.to].push(whole ? x.text : `${x.text[0].toUpperCase()}${x.text.slice(1)}.`);
  }
  for (const k of Object.keys(soap) as (keyof typeof soap)[]) f.soap[k] = soap[k].join(" ");
  // A named shock or failure makes the plain symptom codes redundant.
  if (f.diagnoses.some((d) => !SYMPTOMS.has(d.code) && !d.uncertain)) f.diagnoses = f.diagnoses.filter((d) => !SYMPTOMS.has(d.code));
  // Keep the most specific code in each family (first match wins, since patterns run specific to general per sentence).
  const fam = new Map(ICD.map((r) => [r[0], r[4]?.fam]));
  const vague = new Set(ICD.filter((r) => r[4]?.hint).map((r) => r[0]));
  f.diagnoses = f.diagnoses.filter((d) => !(vague.has(d.code) && fam.get(d.code) && f.diagnoses.some((o) => o !== d && fam.get(o.code) === fam.get(d.code) && !vague.has(o.code))));
  return f;
}
