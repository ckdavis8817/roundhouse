import type { Prisma } from "@/generated/prisma/client";
import { notFound } from "./api";
import { db, type Tx } from "./db";
import type { SessionUser } from "./session";

/** A clinician sees their own patients and those of their call group. Nobody else's. */
export const visibleTo = (u: SessionUser): Prisma.EncounterWhereInput => ({
  practiceId: u.practiceId,
  OR: [{ attendingId: u.id }, ...(u.callGroupId ? [{ attending: { callGroupId: u.callGroupId } }] : [])],
});

export async function getEncounter(tx: Tx | typeof db, u: SessionUser, id: string) {
  const e = await tx.encounter.findFirst({ where: { AND: [{ id }, visibleTo(u)] } });
  if (!e) throw notFound();
  return e;
}
