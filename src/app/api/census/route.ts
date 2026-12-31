import { CLINICAL, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { db } from "@/lib/db";
import { getCensus } from "@/lib/services/census";

export const GET = route(CLINICAL, async ({ user, background }) => {
  const c = await getCensus(user);
  // Polls repeat what is already on screen, so only a real load is a new disclosure.
  if (!background) await log(db, user, "VIEW_CENSUS", undefined, undefined, { encounters: c.patients.map((p) => p.id) });
  return c;
});
