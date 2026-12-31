import { z } from "zod";
import { BACK_OFFICE, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { db } from "@/lib/db";
import { listSuperbills } from "@/lib/services/billing";

const Status = z.enum(["DRAFT", "SUBMITTED", "FLAGGED_QUERY", "VERIFIED", "EXPORTED_TO_PMS"]);
export const GET = route(BACK_OFFICE, async ({ req, user, background }) => {
  const status = Status.parse(req.nextUrl.searchParams.get("status") ?? "SUBMITTED");
  const r = await listSuperbills(user, status);
  if (!background) await log(db, user, "VIEW_SUPERBILLS", undefined, undefined, { status, charges: r.rows.map((x) => x.id) });
  return r;
});
