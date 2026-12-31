import sharp from "sharp";
import { z } from "zod";
import { ApiError, CLINICAL, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { enqueue } from "@/lib/jobs";

const Fields = z.object({ clientKey: z.uuid(), kind: z.enum(["STICKER", "WRISTBAND", "FACE_SHEET"]), facilityId: z.string().max(40).nullable() });
const MAX_PAGES = 8, MAX_BYTES = 12_000_000;

/** Saves the photo and returns at once. Reading it happens in the background. */
export const POST = route(CLINICAL, async ({ req, user }) => {
  const form = await req.formData();
  const f = Fields.parse({ clientKey: form.get("clientKey"), kind: form.get("kind"), facilityId: form.get("facilityId") || null });
  const files = form.getAll("page").filter((p): p is File => p instanceof File);
  if (!files.length || files.length > MAX_PAGES) throw new ApiError(400, `Send 1 to ${MAX_PAGES} pages`);
  if (f.facilityId && !(await db.facility.count({ where: { id: f.facilityId, practiceId: user.practiceId } }))) throw new ApiError(400, "Unknown hospital");

  const seen = await db.faceSheetAsset.findUnique({ where: { clientKey: f.clientKey } });
  if (seen) { if (seen.uploadedById !== user.id) throw new ApiError(409, "Key already used"); return { id: seen.id, repeated: true }; }

  const pages: Buffer[] = [];
  for (const file of files) {
    if (file.size > MAX_BYTES) throw new ApiError(413, "That photo is too large");
    // Decoding and re-encoding proves it is an image and strips GPS and other camera metadata.
    try { pages.push(await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 50_000_000 }).rotate().resize({ width: 2000, height: 2600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer()); }
    catch { throw new ApiError(400, "That file isn't a photo we can read"); }
  }
  const id = await db.$transaction(async (tx) => {
    const a = await tx.faceSheetAsset.create({ data: { ...f, practiceId: user.practiceId, uploadedById: user.id } });
    for (const [i, p] of pages.entries()) await tx.assetPage.create({ data: { assetId: a.id, pageIndex: i, mime: "image/jpeg", cipher: encrypt(p, `${a.id}:${i}`) } });
    await log(tx, user, "PHOTO_CAPTURED", "FaceSheetAsset", a.id, { kind: f.kind, pages: pages.length });
    return a.id;
  });
  await enqueue({ type: "asset", id });
  return { id };
});
