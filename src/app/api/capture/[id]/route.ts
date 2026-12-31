import { z } from "zod";
import { ApiError, CLINICAL, notFound, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { StickerSchema, type Sticker } from "@/lib/ai/types";
import { db } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { intake } from "@/lib/services/capture";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("retry") }),
  z.object({ action: z.literal("discard") }),
  z.object({ action: z.literal("save"), fields: StickerSchema.partial(), facilityId: z.string().nullish(), same: z.boolean().nullish() }),
]);

/** The doctor settles a photo we couldn't finish on our own. */
export const POST = route(CLINICAL, async ({ req, user, params }) => {
  const b = Body.parse(await req.json());
  const asset = await db.faceSheetAsset.findFirst({ where: { id: params.id, uploadedById: user.id } });
  if (!asset) throw notFound();
  if (b.action === "retry") {
    if (asset.status !== "FAILED") throw new ApiError(409, "Nothing to retry");
    await enqueue({ type: "asset", id: asset.id });
    return;
  }
  return db.$transaction(async (tx) => {
    const now = await tx.faceSheetAsset.findUniqueOrThrow({ where: { id: asset.id } });
    if (!["NEEDS_REVIEW", "FAILED"].includes(now.status)) throw new ApiError(409, "This one is already settled");
    if (b.action === "discard") await tx.faceSheetAsset.update({ where: { id: now.id }, data: { status: "FAILED", issue: "Discarded" } });
    else {
      if (b.facilityId && !(await tx.facility.count({ where: { id: b.facilityId, practiceId: user.practiceId } }))) throw new ApiError(400, "Unknown hospital");
      const blank = Object.fromEntries(Object.keys(StickerSchema.shape).map((k) => [k, null]));
      const fields = { ...blank, ...(now.extracted as object | null), ...b.fields, ...(b.facilityId && { facility: null }) } as Sticker;
      const choice = b.same && now.candidateId ? { patientId: now.candidateId } : b.same === false ? "new" : undefined;
      await intake(tx, { ...now, facilityId: b.facilityId ?? now.facilityId }, fields, user.timezone, choice);
    }
    await log(tx, user, "PHOTO_RESOLVED", "FaceSheetAsset", now.id, { action: b.action, same: b.action === "save" ? (b.same ?? null) : null });
    const after = await tx.faceSheetAsset.findUniqueOrThrow({ where: { id: now.id } });
    return { status: after.status, issue: after.issue };
  });
});
