import { z } from "zod";
import { CLINICAL, route } from "@/lib/api";
import { db } from "@/lib/db";

const Body = z.object({ code: z.string().max(12), on: z.boolean() });
export const POST = route(CLINICAL, async ({ req, user }) => {
  const { code, on } = Body.parse(await req.json());
  if (on) await db.providerFavorite.createMany({ data: [{ userId: user.id, code }], skipDuplicates: true });
  else await db.providerFavorite.deleteMany({ where: { userId: user.id, code } });
});
