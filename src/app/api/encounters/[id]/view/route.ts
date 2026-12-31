import { getEncounter } from "@/lib/access";
import { CLINICAL, route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { db } from "@/lib/db";

export const POST = route(CLINICAL, async ({ user, params }) => {
  const e = await getEncounter(db, user, params.id);
  await log(db, user, "VIEW_PATIENT", "Encounter", e.id, { patient: e.patientId });
});
