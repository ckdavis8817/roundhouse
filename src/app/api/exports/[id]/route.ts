import { ApiError, BACK_OFFICE, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { db } from "@/lib/db";
import { FORMATS } from "@/lib/export/build";
import { loadBatch } from "@/lib/services/exports";

export const GET = route(BACK_OFFICE, async ({ req, user, params }) => {
  const key = req.nextUrl.searchParams.get("format") ?? "csv";
  if (!Object.hasOwn(FORMATS, key)) throw new ApiError(400, "Format must be csv, hl7 or x12");
  const f = FORMATS[key as keyof typeof FORMATS], b = await loadBatch(user, params.id);
  await log(db, user, "EXPORT_DOWNLOADED", "ExportBatch", b.id, { format: key, charges: b.claims.length });
  return new Response(f.build(b), { headers: { "content-type": f.type, "content-disposition": `attachment; filename="roundhouse-${b.id}.${f.ext}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
});
