import { z } from "zod";
import { CLINICAL, route } from "@/lib/api";
import { handOff } from "@/lib/services/handoff";

const Body = z.object({ toId: z.string(), encounterIds: z.array(z.string()).min(1).max(200), note: z.string().max(1000).optional() });
export const POST = route(CLINICAL, async ({ req, user }) => { const b = Body.parse(await req.json()); return handOff(user, b.toId, b.encounterIds, b.note); });
