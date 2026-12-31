import { z } from "zod";
import { BACK_OFFICE, route } from "@/lib/api";
import { askDoctor, getSuperbill, setVerified } from "@/lib/services/billing";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("ask"), question: z.string().trim().min(3).max(500), code: z.string().max(12).optional() }),
  z.object({ action: z.literal("verify") }),
  z.object({ action: z.literal("unverify") }),
]);
export const GET = route(BACK_OFFICE, ({ user, params }) => getSuperbill(user, params.id));
export const POST = route(BACK_OFFICE, async ({ req, user, params }) => {
  const b = Body.parse(await req.json());
  if (b.action === "ask") await askDoctor(user, params.id, b.question, b.code);
  else await setVerified(user, params.id, b.action === "verify");
});
