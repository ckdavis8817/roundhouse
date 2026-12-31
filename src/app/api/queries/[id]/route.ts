import { z } from "zod";
import { CLINICAL, route } from "@/lib/api";
import { answerQuery } from "@/lib/services/billing";

const Body = z.object({ answer: z.string().trim().min(1).max(500), swapTo: z.string().max(12).optional() });
export const POST = route(CLINICAL, async ({ req, user, params }) => { const b = Body.parse(await req.json()); await answerQuery(user, params.id, b.answer, b.swapTo); });
