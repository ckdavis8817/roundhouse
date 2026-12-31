import { z } from "zod";
import { CLINICAL, route } from "@/lib/api";
import { db } from "@/lib/db";

const Body = z.object({ endpoint: z.url({ protocol: /^https$/ }).max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });
export const POST = route(CLINICAL, async ({ req, user }) => {
  const { endpoint, keys } = Body.parse(await req.json());
  await db.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...keys, userId: user.id }, update: { ...keys, userId: user.id } });
});
