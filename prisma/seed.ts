import "dotenv/config";
import sharp from "sharp";
import { stickerPng } from "../scripts/sticker-image";
import type { Specialty } from "../src/generated/prisma/enums";
import { readDictation } from "../src/lib/ai/local";
import { encrypt, hashPassword } from "../src/lib/crypto";
import { addDays, toDate, todayIn } from "../src/lib/dates";
import { db } from "../src/lib/db";
import { nameKey } from "../src/lib/services/capture";
import { refreshAudit } from "../src/lib/services/charge";
import { CPT, ICD } from "./codes";

/** Everything here is invented. No real patient, clinician, hospital or NPI. */
export const DEMO_PASSWORD = "rounds-demo-2026";
const TZ = "America/New_York";
const today = todayIn(TZ), ago = (n: number) => addDays(today, -n);
const SP: Record<string, Specialty> = { H: "HOSPITALIST", C: "CARDIOLOGY", N: "NEPHROLOGY", S: "SURGERY", B: "BEHAVIORAL_HEALTH" };
const us = (ymd: string) => { const [y, m, d] = ymd.split("-"); return `${m}/${d}/${y}`; };

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

async function main() {
  if (await db.practice.count()) { console.log("Already seeded. Use `npm run db:reset` to start over."); return; }

  const search = (...s: string[]) => s.join(" ").toLowerCase().replace(/\|/g, " ");
  await db.codeDictionary.createMany({
    data: [
      ...ICD.map(([code, label, syn, sp, x]) => ({ code, kind: "ICD10" as const, label, synonyms: syn.split("|"), searchText: search(code, label, syn), specialties: [...sp].map((s) => SP[s]), family: x?.fam, specificityHint: x?.hint, acuity: x?.ac ?? 1 })),
      ...CPT.map(([code, label, syn, sp, fee, category, global, fam]) => ({ code, kind: "CPT" as const, label, synonyms: syn.split("|"), searchText: search(code, label, syn), specialties: [...sp].map((s) => SP[s]), family: fam, category, feeCents: fee * 100, globalDays: global })),
    ],
  });
  const dict = new Map((await db.codeDictionary.findMany()).map((c) => [c.code, c]));

  const practice = await db.practice.create({ data: { name: "Harborline Inpatient Group", npi: "1999999984", taxId: "00-0000000", timezone: TZ } });
  const group = await db.callGroup.create({ data: { practiceId: practice.id, name: "Weekend call" } });
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const user = (name: string, email: string, role: "PROVIDER" | "GROUP_LEAD" | "BILLER" | "ADMIN", x: { credential?: string; specialty?: Specialty; npi?: string } = {}) =>
    db.user.create({ data: { practiceId: practice.id, name, email: `${email}@harborline.test`, role, passwordHash, callGroupId: role === "PROVIDER" || role === "GROUP_LEAD" ? group.id : null, ...x } });
  const okafor = await user("Maya Okafor", "okafor", "PROVIDER", { credential: "MD", specialty: "HOSPITALIST", npi: "1999999992" });
  const reyes = await user("Daniel Reyes", "reyes", "GROUP_LEAD", { credential: "MD", specialty: "CARDIOLOGY", npi: "1999999976" });
  const nair = await user("Priya Nair", "nair", "PROVIDER", { credential: "NP", specialty: "HOSPITALIST", npi: "1999999968" });
  const biller = await user("Tess Lindqvist", "billing", "BILLER");
  await user("Sam Abara", "admin", "ADMIN");

  const mg = await db.facility.create({ data: { practiceId: practice.id, name: "Mercy General Hospital", shortName: "Mercy General", aliases: ["Mercy General"], npi: "1999999950", address: "100 Harbor Ave", city: "Portside", state: "NY", zip: "10000" } });
  const rm = await db.facility.create({ data: { practiceId: practice.id, name: "Ridgemont Medical Center", shortName: "Ridgemont", aliases: ["Ridgemont"], npi: "1999999943", address: "55 Ridge Rd", city: "Portside", state: "NY", zip: "10001" } });

  type P = { last: string; first: string; dob: string; sex: string; mrn: string; fac: typeof mg; room: string; day: number; who: typeof okafor; allergies: string[]; ins: [string, string, string?]; ins2?: [string, string]; dx: string[]; em?: string; yesterday?: string };
  const rounding: P[] = [
    { last: "Gable", first: "Dorothy", dob: "1944-06-02", sex: "F", mrn: "MG448210", fac: mg, room: "412-B", day: 3, who: okafor, allergies: ["Penicillin"], ins: ["Medicare Part B", "1EG4TE5MK73"], ins2: ["AARP Supplement", "88120045"], dx: ["I50.23", "J18.9"], em: "99232", yesterday: "Mrs. Gable, day 2 for acute on chronic systolic heart failure and pneumonia. Crackles at both bases, on 3 liters. BNP 1800, creatinine 1.2. Continue IV Lasix and ceftriaxone." },
    { last: "Whitlock", first: "Henry", dob: "1958-11-19", sex: "M", mrn: "MG448377", fac: mg, room: "ICU-07", day: 2, who: okafor, allergies: [], ins: ["Aetna PPO", "W204418832", "0911827"], dx: ["J96.01", "J15.212"], em: "99232", yesterday: "Mr. Whitlock, admitted overnight with acute hypoxic respiratory failure and MRSA pneumonia, improving on 4 liters. Continue vancomycin." },
    { last: "Tran", first: "Minh", dob: "1966-02-08", sex: "M", mrn: "MG448402", fac: mg, room: "ICU-03", day: 1, who: okafor, allergies: ["Sulfa"], ins: ["UnitedHealthcare", "913345871", "7K2210"], dx: [] },
    { last: "Ferris", first: "Joan", dob: "1951-09-27", sex: "F", mrn: "MG448119", fac: mg, room: "418-A", day: 4, who: okafor, allergies: ["Codeine", "Latex"], ins: ["Medicare Part B", "3FT9AC2RD18"], dx: ["J44.1", "I10"], em: "99232", yesterday: "Mrs. Ferris, COPD exacerbation, wheezing less, on 1 liter. Continue prednisone and nebs. Hypertension stable." },
    { last: "Bell", first: "Marcus", dob: "1979-04-15", sex: "M", mrn: "MG448455", fac: mg, room: "420-A", day: 2, who: okafor, allergies: [], ins: ["Cigna", "U71190462", "3341990"], dx: ["L03.90", "N17.9"], em: "99232", yesterday: "Mr. Bell, cellulitis with AKI. Creatinine 1.9, white count 14. Started cefazolin and IV fluids." },
    { last: "Ortega", first: "Luz", dob: "1948-12-30", sex: "F", mrn: "RM220871", fac: rm, room: "210", day: 5, who: okafor, allergies: ["Aspirin"], ins: ["Humana Medicare Advantage", "H58820117"], dx: ["K92.2", "D62", "I12.9", "N18.4"], em: "99232", yesterday: "Mrs. Ortega, GI bleed and acute blood loss anemia. One more dark stool. Hemoglobin 7.6, got one unit. CKD stage 4 and hypertension stable. Continue pantoprazole drip." },
    { last: "Novak", first: "Peter", dob: "1962-07-21", sex: "M", mrn: "MG448390", fac: mg, room: "CCU-02", day: 2, who: reyes, allergies: ["Iodine contrast"], ins: ["BlueCross BlueShield", "XJH882014553", "10-7754"], dx: ["I21.4"], em: "99222", yesterday: "Mr. Novak, NSTEMI. Troponin 2.1 and rising. I personally read the ECG, lateral ST depression. Started heparin drip and metoprolol." },
    { last: "Adeyemi", first: "Grace", dob: "1955-03-03", sex: "F", mrn: "RM220904", fac: rm, room: "305", day: 3, who: reyes, allergies: [], ins: ["Medicare Part B", "7QK1WM4XH60"], dx: ["I50.33", "I48.19"], em: "99232", yesterday: "Mrs. Adeyemi, acute on chronic diastolic heart failure with persistent afib. Still 2 plus edema. Continue IV Lasix." },
    { last: "Kim", first: "Soo-ah", dob: "1995-08-11", sex: "F", mrn: "MG448431", fac: mg, room: "322", day: 2, who: nair, allergies: [], ins: ["Oscar Health", "OSC4471902"], dx: ["E10.10", "E87.6"], em: "99222", yesterday: "Ms. Kim, type 1 with DKA. Gap 24, bicarb 9, potassium 3.1. Started insulin drip and fluids." },
    { last: "Dawson", first: "Earl", dob: "1939-01-25", sex: "M", mrn: "MG448366", fac: mg, room: "330", day: 3, who: nair, allergies: ["Morphine"], ins: ["Medicare Part B", "9GN5YU3PL47"], dx: ["S72.009A", "F05"], em: "99232", yesterday: "Mr. Dawson, hip fracture, going to the OR this afternoon. Delirium at night. Start low dose quetiapine at night." },
  ];

  const mkPatient = (p: Omit<P, "day" | "who" | "room" | "dx" | "em" | "yesterday">) => db.patient.create({
    data: { practiceId: practice.id, firstName: p.first, lastName: p.last, nameKey: nameKey(p.last, p.first), dob: toDate(p.dob), gender: p.sex, allergies: p.allergies, primaryCarrier: p.ins[0], primarySubscriberId: p.ins[1], primaryGroupId: p.ins[2], secondaryCarrier: p.ins2?.[0], secondarySubscriberId: p.ins2?.[1], identifiers: { create: { facilityId: p.fac.id, mrn: p.mrn } } },
  });
  const problems = (codes: string[]) => codes.map((c) => ({ code: c, label: dict.get(c)!.label }));
  const line = (code: string, position: number, source: "AI" | "PROVIDER" | "AUDIT" = "AI") => { const d = dict.get(code)!; return { code, kind: d.kind, label: d.label, feeCents: d.feeCents, position, source }; };

  /** A finished charge from an earlier day. `from` marks one the audit upgraded. */
  async function pastCharge(o: { encounterId: string; providerId: string; dos: string; em: string; dx: string[]; status: "SUBMITTED" | "VERIFIED" | "EXPORTED_TO_PMS"; from?: string; radar?: boolean; text?: string; batchId?: string }) {
    const started = new Date(toDate(o.dos).getTime() + (13 + rand() * 6) * 3600_000), sent = new Date(started.getTime() + (3 + rand() * 40) * 60_000);
    const facts = o.text ? readDictation(o.text) : null;
    const c = await db.charge.create({
      data: {
        practiceId: practice.id, encounterId: o.encounterId, providerId: o.providerId, dos: toDate(o.dos), status: o.status, visitType: o.em.startsWith("9922") ? "INITIAL" : o.em === "99238" || o.em === "99239" ? "DISCHARGE" : "SUBSEQUENT",
        transcript: o.text, facts: facts ?? undefined, soap: facts?.soap, scribeStatus: facts ? "DONE" : null, aiEngine: facts ? "local" : null, fromRadar: !!o.radar, startedAt: started, submittedAt: sent,
        verifiedAt: o.status === "SUBMITTED" ? null : new Date(sent.getTime() + 3 * 3600_000), exportedAt: o.status === "EXPORTED_TO_PMS" ? new Date(sent.getTime() + 20 * 3600_000) : null, exportBatchId: o.batchId,
        lines: { create: [line(o.em, 0, o.from ? "AUDIT" : "AI"), ...o.dx.map((d, i) => line(d, 100 + i))] },
      },
    });
    if (o.from) await db.auditSuggestion.create({ data: { chargeId: c.id, fingerprint: `UNDERCODED|${o.from}|${o.em}`, rule: "UNDERCODED", severity: "REVENUE", title: `Your note supports ${o.em}, not ${o.from}`, message: "Accepted before the charge went out.", currentCode: o.from, suggestedCode: o.em, deltaCents: dict.get(o.em)!.feeCents - dict.get(o.from)!.feeCents, status: "ACCEPTED", resolvedById: o.providerId, resolvedAt: sent } });
    return c;
  }

  // Stays that already ended, so trends and "seen before" have something to stand on.
  const batch = await db.exportBatch.create({ data: { practiceId: practice.id, createdById: biller.id, createdAt: new Date(toDate(ago(2)).getTime() + 21 * 3600_000) } });
  const past: [Omit<P, "day" | "who" | "room" | "em" | "yesterday">, number, number, typeof okafor][] = [
    [{ last: "Pruitt", first: "Harold", dob: "1947-05-09", sex: "M", mrn: "MG447021", fac: mg, allergies: ["Penicillin"], ins: ["Medicare Part B", "2AB7CD1EF34"], dx: ["J44.1", "I50.32"] }, 13, 9, okafor],
    [{ last: "Lindgren", first: "Astrid", dob: "1953-10-14", sex: "F", mrn: "RM219333", fac: rm, allergies: [], ins: ["Aetna PPO", "W889120034", "0911827"], dx: ["K85.90", "E87.1"] }, 12, 8, okafor],
    [{ last: "Baptiste", first: "Jean", dob: "1960-01-31", sex: "M", mrn: "MG447188", fac: mg, allergies: [], ins: ["Cigna", "U40019922", "3341990"], dx: ["I21.4", "I25.10"] }, 13, 10, reyes],
    [{ last: "Marsh", first: "Evelyn", dob: "1938-08-23", sex: "F", mrn: "MG447460", fac: mg, allergies: ["Sulfa"], ins: ["Medicare Part B", "5HJ2KL8MN90"], dx: ["I50.23", "N17.9"] }, 11, 5, reyes],
    [{ last: "Osei", first: "Kwame", dob: "1971-06-17", sex: "M", mrn: "MG447702", fac: mg, allergies: [], ins: ["UnitedHealthcare", "904417723", "7K2210"], dx: ["A41.9", "J18.9"] }, 9, 4, nair],
    [{ last: "Vance", first: "Rosalind", dob: "1949-02-12", sex: "F", mrn: "RM219870", fac: rm, allergies: ["Codeine"], ins: ["Humana Medicare Advantage", "H40028831"], dx: ["N10", "E11.65"] }, 8, 3, nair],
  ];
  for (const [p, start, end, who] of past) {
    const pt = await mkPatient(p);
    const e = await db.encounter.create({ data: { practiceId: practice.id, patientId: pt.id, facilityId: p.fac.id, attendingId: who.id, admitDate: toDate(ago(start)), status: "DISCHARGED", dischargedAt: new Date(toDate(ago(end)).getTime() + 18 * 3600_000), problems: problems(p.dx) } });
    for (let d = start; d >= end; d--) {
      if (d !== start && d !== end && rand() < 0.12) continue; // A day nobody billed. It happens, and the dashboard should show it.
      const up = d !== start && d !== end && rand() < 0.4;
      await pastCharge({ encounterId: e.id, providerId: who.id, dos: ago(d), em: d === start ? "99223" : d === end ? (rand() < 0.5 ? "99239" : "99238") : up ? "99233" : "99232", from: up ? "99232" : undefined, dx: p.dx, status: "EXPORTED_TO_PMS", radar: rand() < 0.15, batchId: batch.id });
    }
  }

  // Today's list: ten patients in two hospitals.
  for (const p of rounding) {
    const pt = await mkPatient(p), admit = ago(p.day - 1);
    const e = await db.encounter.create({ data: { practiceId: practice.id, patientId: pt.id, facilityId: p.fac.id, attendingId: p.who.id, room: p.room, admitDate: toDate(admit), problems: problems(p.dx) } });
    const png = await stickerPng({ name: `${p.last}, ${p.first}`, dob: us(p.dob), sex: p.sex, mrn: p.mrn, facility: p.fac.name, room: p.room, admit: us(admit), attending: p.who.name.split(" ")[1].toUpperCase(), ins: p.ins[0], sub: p.ins[1], grp: p.ins[2], ins2: p.ins2?.[0], sub2: p.ins2?.[1] });
    const a = await db.faceSheetAsset.create({ data: { clientKey: crypto.randomUUID(), practiceId: practice.id, uploadedById: p.who.id, facilityId: p.fac.id, kind: "STICKER", status: "DONE", patientId: pt.id, encounterId: e.id, createdAt: new Date(toDate(admit).getTime() - 48 * 3600_000), processedAt: new Date() } });
    await db.assetPage.create({ data: { assetId: a.id, pageIndex: 0, mime: "image/jpeg", cipher: encrypt(await sharp(png).jpeg({ quality: 90 }).toBuffer(), `${a.id}:0`) } });
    for (let d = p.day - 1; d >= 1; d--) {
      if (p.last === "Ortega" && d === 2) continue; // One missed day on purpose
      const c = await pastCharge({ encounterId: e.id, providerId: p.who.id, dos: ago(d), em: d === p.day - 1 && d > 1 ? "99223" : d === 1 ? p.em! : "99232", dx: p.dx, status: d > 1 ? "VERIFIED" : "SUBMITTED", text: d === 1 ? p.yesterday : undefined });
      await db.$transaction((tx) => refreshAudit(tx, c.id));
      // These went out, so anything the audit asked about was answered at the time.
      await db.auditSuggestion.updateMany({ where: { chargeId: c.id, status: "OPEN", severity: { not: "INFO" } }, data: { status: "DISMISSED", reason: "It's in the hospital note", resolvedById: p.who.id, resolvedAt: new Date() } });
      // Two questions already waiting, one for each doctor who left out a side.
      const ask = d === 1 && (p.last === "Bell" ? ["L03.90", "Which leg is the cellulitis on?"] : p.last === "Dawson" ? ["S72.009A", "Need laterality for the hip fracture. Right or left?"] : null);
      if (ask) {
        await db.billerQuery.create({ data: { chargeId: c.id, askedById: biller.id, providerId: p.who.id, code: ask[0], question: ask[1], createdAt: new Date(Date.now() - 50 * 60_000) } });
        await db.charge.update({ where: { id: c.id }, data: { status: "FLAGGED_QUERY" } });
      }
    }
  }
  for (const code of ["99232", "99233", "99239", "I50.23", "J18.9", "N17.9"]) await db.providerFavorite.create({ data: { userId: okafor.id, code } });
  for (const code of ["93010", "93306", "I21.4", "I48.0"]) await db.providerFavorite.create({ data: { userId: reyes.id, code } });

  console.log(`Seeded ${ICD.length} ICD-10 and ${CPT.length} CPT codes, 3 providers, 1 biller, 1 admin, 2 hospitals, ${rounding.length} rounding patients.`);
  console.log(`Sign in as okafor, reyes, nair, billing or admin @harborline.test with "${DEMO_PASSWORD}".`);
}

main().then(() => db.$disconnect(), async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
