import { z } from "zod";
import { CLINICAL, notFound, route } from "@/lib/api";
import { db } from "@/lib/db";
import { chargeDto, chargeInclude } from "@/lib/services/census";
import { applyAction } from "@/lib/services/charge";

const code = z.string().max(12);
const text = z.string().max(6000);
const Body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("acceptProposal"), codes: z.array(code).max(40) }),
  z.object({ type: z.literal("addCode"), code }),
  z.object({ type: z.literal("removeCode"), code }),
  z.object({ type: z.literal("toggleModifier"), code, modifier: z.string().regex(/^[A-Z0-9]{2}$/) }),
  z.object({ type: z.literal("setUnits"), code, units: z.number().int().min(1).max(20) }),
  z.object({ type: z.literal("saveSoap"), soap: z.object({ subjective: text, objective: text, assessment: text, plan: text }) }),
  z.object({ type: z.literal("accept"), suggestionId: z.string() }),
  z.object({ type: z.literal("dismiss"), suggestionId: z.string(), reason: z.string().max(300).optional() }),
  z.object({ type: z.literal("submit") }),
  z.object({ type: z.literal("recall") }),
]);

const load = async (id: string, providerId: string) => {
  const c = await db.charge.findFirst({ where: { id, providerId }, include: chargeInclude });
  if (!c) throw notFound();
  return chargeDto(c);
};

export const GET = route(CLINICAL, ({ user, params }) => load(params.id, user.id));
export const POST = route(CLINICAL, async ({ req, user, params }) => {
  await applyAction(user, params.id, Body.parse(await req.json()));
  return load(params.id, user.id);
});
