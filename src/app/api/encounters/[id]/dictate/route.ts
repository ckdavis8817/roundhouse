import { z } from "zod";
import { getEncounter } from "@/lib/access";
import { transcriber } from "@/lib/ai";
import { ApiError, CLINICAL, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { addDays, todayIn, toYmd } from "@/lib/dates";
import { db } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { assertEditable, lockCharge, openCharge } from "@/lib/services/charge";

const Body = z.object({
  text: z.string().trim().min(3).max(8000).optional(),
  dos: z.iso.date(),
  /** "replace" sends the whole dictation box. "append" is used by the offline queue, which can't see what is already there. */
  mode: z.enum(["replace", "append"]).default("replace"),
  fromRadar: z.boolean().optional(),
});

export const POST = route(CLINICAL, async ({ req, user, params }) => {
  let audio: File | null = null, raw: unknown;
  if (req.headers.get("content-type")?.startsWith("multipart/")) {
    const f = await req.formData(), a = f.get("audio");
    audio = a instanceof File ? a : null;
    raw = { dos: f.get("dos"), mode: f.get("mode") ?? undefined };
  } else raw = await req.json();
  const b = Body.parse(raw);
  const today = todayIn(user.timezone);
  // Offline dictations can land a little late, but the date of service is when they were spoken.
  if (b.dos > today || b.dos < addDays(today, -3)) throw new ApiError(400, "Date of service must be within the last 3 days");
  const encounter = await getEncounter(db, user, params.id);
  if (b.dos < toYmd(encounter.admitDate)) throw new ApiError(400, "That's before the admission date");

  let text = b.text;
  if (audio) {
    if (audio.size > 20_000_000) throw new ApiError(413, "That recording is too long");
    const t = await transcriber();
    if (!t) throw new ApiError(501, "No speech service is connected yet. Type your summary instead.");
    text = (await t.transcribe(audio)).trim(); // The recording itself is never stored.
  }
  if (!text) throw new ApiError(400, "Nothing to save");

  const id = await db.$transaction(async (tx) => {
    const { id } = await openCharge(tx, user, encounter, b.dos, { fromRadar: b.fromRadar });
    const c = await lockCharge(tx, { id, practiceId: user.practiceId, providerId: user.id });
    assertEditable(c);
    const old = c.transcript ?? "";
    const transcript = b.mode === "replace" || !old ? text : old.includes(text) ? old : `${old}\n${text}`;
    await tx.charge.update({ where: { id }, data: { transcript, scribeStatus: "PENDING", scribeError: null } });
    await log(tx, user, "DICTATION_SAVED", "Charge", id, { via: audio ? "audio" : "text", mode: b.mode });
    return id;
  });
  await enqueue({ type: "dictation", id });
  return { id };
});
