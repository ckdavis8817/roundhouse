import type { FaceSheetAsset } from "@/generated/prisma/client";
import { engine } from "../ai";
import type { Image, Sticker } from "../ai/types";
import { log } from "../audit-log";
import { decrypt } from "../crypto";
import { toDate, todayIn, toYmd } from "../dates";
import { db, type Tx } from "../db";

export const nameKey = (last: string, first: string) => `${last}|${first}`.toLowerCase().normalize("NFD").replace(/[^a-z|]/g, "");
const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

type Match = { kind: "match"; patientId: string; how: string } | { kind: "ask"; patientId: string; why: string } | { kind: "new" };

/** Same person only on strong evidence. Anything in between goes to the doctor, because a wrong merge is worse than a question. */
export async function findPatient(tx: Tx, practiceId: string, facilityId: string | null, s: Sticker): Promise<Match> {
  const key = nameKey(s.lastName!, s.firstName!), dob = toDate(s.dob!);
  if (s.mrn && facilityId) {
    const hit = await tx.patientIdentifier.findUnique({ where: { facilityId_mrn: { facilityId, mrn: s.mrn } }, include: { patient: true } });
    if (hit) {
      const sameDob = hit.patient.dob.getTime() === dob.getTime(), near = editDistance(hit.patient.nameKey, key) <= 2;
      if (sameDob && near) return { kind: "match", patientId: hit.patientId, how: "MRN and birth date" };
      return { kind: "ask", patientId: hit.patientId, why: `This MRN belongs to someone with a different ${sameDob ? "name" : "birth date"}. Check the label.` };
    }
  }
  const sameDay = await tx.patient.findMany({ where: { practiceId, dob } });
  const exact = sameDay.filter((p) => p.nameKey === key);
  if (exact.length === 1) return { kind: "match", patientId: exact[0].id, how: "name and birth date" };
  const near = exact[0] ?? sameDay.find((p) => editDistance(p.nameKey, key) <= 2);
  if (near) return { kind: "ask", patientId: near.id, why: "Same birth date and a very similar name. Same person?" };
  return { kind: "new" };
}

export function missingFields(s: Sticker, facilityId: string | null, today: string) {
  const miss: string[] = [];
  if (!s.firstName || !s.lastName) miss.push("name");
  if (!s.dob || s.dob > today) miss.push("birth date");
  if (!facilityId) miss.push("hospital");
  return miss;
}

export async function matchFacility(tx: Tx, practiceId: string, printed: string | null) {
  if (!printed) return null;
  const p = letters(printed);
  const all = await tx.facility.findMany({ where: { practiceId } });
  return all.find((f) => [f.name, ...f.aliases].some((n) => p.includes(letters(n)) || editDistance(p, letters(n)) <= 2)) ?? null;
}

/** Put a read label on the rounding list. `choice` is set when the doctor has answered a "same person?" question. */
export async function intake(tx: Tx, asset: FaceSheetAsset, s: Sticker, tz: string, choice?: { patientId: string } | "new") {
  // One intake at a time per practice, so two photos of one patient can't create two people.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${asset.practiceId}))`;
  const today = todayIn(tz);
  const facility = (await matchFacility(tx, asset.practiceId, s.facility)) ?? (asset.facilityId ? await tx.facility.findUnique({ where: { id: asset.facilityId } }) : null);
  const facilityId = facility?.id ?? null;
  const save = (data: Partial<Pick<FaceSheetAsset, "status" | "issue" | "matchNote" | "candidateId" | "patientId" | "encounterId">>) =>
    tx.faceSheetAsset.update({ where: { id: asset.id }, data: { ...data, facilityId, extracted: s, processedAt: new Date() } });

  const miss = missingFields(s, facilityId, today);
  if (miss.length) return save({ status: "NEEDS_REVIEW", issue: `Couldn't read the ${miss.join(" or ")}` });

  const m: Match = choice === "new" ? { kind: "new" } : choice ? { kind: "match", patientId: choice.patientId, how: "your confirmation" } : await findPatient(tx, asset.practiceId, facilityId, s);
  if (m.kind === "ask") return save({ status: "NEEDS_REVIEW", issue: m.why, candidateId: m.patientId });

  const who = { id: asset.uploadedById, practiceId: asset.practiceId };
  const insurance = {
    ...(s.primaryCarrier && { primaryCarrier: s.primaryCarrier, primarySubscriberId: s.primarySubscriberId, primaryGroupId: s.primaryGroupId }),
    ...(s.secondaryCarrier && { secondaryCarrier: s.secondaryCarrier, secondarySubscriberId: s.secondarySubscriberId }),
  };
  let patientId: string, note: string | null = null;
  if (m.kind === "match") {
    patientId = m.patientId;
    await tx.patient.update({ where: { id: patientId }, data: insurance });
    const before = await tx.encounter.findFirst({ where: { patientId, status: "DISCHARGED" }, orderBy: { dischargedAt: "desc" } });
    note = before ? `Seen before, last discharged ${toYmd(before.dischargedAt ?? before.admitDate)}` : `Matched by ${m.how}`;
    await log(tx, who, "PATIENT_MATCHED", "Patient", patientId, { by: m.how });
  } else {
    const p = await tx.patient.create({ data: { practiceId: asset.practiceId, firstName: s.firstName!, lastName: s.lastName!, nameKey: nameKey(s.lastName!, s.firstName!), dob: toDate(s.dob!), gender: s.gender, ...insurance } });
    patientId = p.id;
    await log(tx, who, "PATIENT_CREATED", "Patient", p.id);
  }
  // Never move an MRN that already belongs to someone else.
  if (s.mrn) await tx.patientIdentifier.createMany({ data: [{ patientId, facilityId: facilityId!, mrn: s.mrn }], skipDuplicates: true });

  const current = await tx.encounter.findFirst({ where: { patientId, facilityId: facilityId!, status: "ACTIVE" }, include: { attending: true } });
  let encounterId: string;
  if (current) {
    encounterId = current.id;
    if (s.room) await tx.encounter.update({ where: { id: current.id }, data: { room: s.room } });
    note = current.attendingId === asset.uploadedById ? "Already on your list" : `Already on ${current.attending.name}'s list`;
  } else {
    const admit = s.admitDate && s.admitDate <= today ? s.admitDate : today;
    encounterId = (await tx.encounter.create({ data: { practiceId: asset.practiceId, patientId, facilityId: facilityId!, attendingId: asset.uploadedById, room: s.room, admitDate: toDate(admit) } })).id;
  }
  return save({ status: "DONE", issue: null, matchNote: note, candidateId: null, patientId, encounterId });
}

export async function processAsset(id: string) {
  // Claim it. A job left mid-flight by a crash can be picked up again after two minutes.
  const claimed = await db.faceSheetAsset.updateMany({
    where: { id, OR: [{ status: { in: ["PENDING", "FAILED"] } }, { status: "PROCESSING", processedAt: { lt: new Date(Date.now() - 120_000) } }] },
    data: { status: "PROCESSING", processedAt: new Date() },
  });
  if (!claimed.count) return;
  const asset = await db.faceSheetAsset.findUniqueOrThrow({ where: { id }, include: { pages: { orderBy: { pageIndex: "asc" } }, practice: true } });
  try {
    const ai = await engine();
    const fields = await ai.readSticker(asset.pages.map((p) => ({ mime: p.mime as Image["mime"], data: decrypt(p.cipher, `${asset.id}:${p.pageIndex}`) })));
    await db.$transaction(async (tx) => {
      const r = await intake(tx, asset, fields, asset.practice.timezone);
      await log(tx, { id: asset.uploadedById, practiceId: asset.practiceId }, "PHOTO_READ", "FaceSheetAsset", id, { engine: ai.name, result: r.status });
    });
  } catch (e) {
    await db.faceSheetAsset.update({ where: { id }, data: { status: "FAILED", issue: "Couldn't read this photo. Retry or type it in." } });
    throw e;
  }
}
