import { z } from "zod";
import { getEncounter } from "@/lib/access";
import { CLINICAL, route } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { db } from "@/lib/db";
import { openCharge } from "@/lib/services/charge";

const Body = z.object({ evolve: z.boolean().optional(), fromRadar: z.boolean().optional() });

export const POST = route(CLINICAL, async ({ req, user, params }) => {
  const b = Body.parse(await req.json());
  return db.$transaction(async (tx) => ({ id: (await openCharge(tx, user, await getEncounter(tx, user, params.id), todayIn(user.timezone), b)).id }));
});
