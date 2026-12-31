import { z } from "zod";
import { BACK_OFFICE, route } from "@/lib/api";
import { db } from "@/lib/db";
import { createBatch } from "@/lib/services/exports";

const Body = z.object({ chargeIds: z.array(z.string()).max(500).optional() });
export const POST = route(BACK_OFFICE, async ({ req, user }) => createBatch(user, Body.parse(await req.json()).chargeIds));
export const GET = route(BACK_OFFICE, async ({ user }) =>
  (await db.exportBatch.findMany({ where: { practiceId: user.practiceId }, orderBy: { createdAt: "desc" }, take: 30, include: { createdBy: true, _count: { select: { charges: true } } } }))
    .map((b) => ({ id: b.id, at: b.createdAt.toISOString(), by: b.createdBy.name, count: b._count.charges })));
