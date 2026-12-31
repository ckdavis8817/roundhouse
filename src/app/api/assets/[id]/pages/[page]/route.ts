import { notFound, route } from "@/lib/api";
import { visibleTo } from "@/lib/access";
import { log } from "@/lib/audit-log";
import { decrypt } from "@/lib/crypto";
import { db } from "@/lib/db";

export const GET = route(["PROVIDER", "GROUP_LEAD", "BILLER"], async ({ user, params }) => {
  // Billers only see photos behind a charge that was sent to them.
  const scope = user.role === "BILLER" ? { encounter: { charges: { some: { status: { not: "DRAFT" as const } } } } } : { OR: [{ uploadedById: user.id }, { encounter: visibleTo(user) }] };
  const p = await db.assetPage.findFirst({ where: { assetId: params.id, pageIndex: Number(params.page) || 0, asset: { practiceId: user.practiceId, ...scope } } });
  if (!p) throw notFound();
  await log(db, user, "VIEW_PHOTO", "FaceSheetAsset", params.id, { page: p.pageIndex });
  return new Response(new Uint8Array(decrypt(p.cipher, `${p.assetId}:${p.pageIndex}`)), { headers: { "content-type": p.mime, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-disposition": "inline" } });
});
