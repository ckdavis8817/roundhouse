import { redirect } from "next/navigation";
import type { Role } from "@/generated/prisma/enums";
import { currentUser } from "./session";

export const homeFor = (r: Role) => (r === "BILLER" ? "/billing" : r === "ADMIN" ? "/admin" : "/round");
export async function guard(roles: Role[]) {
  const u = await currentUser(null, false);
  if (!u) redirect("/login");
  if (!roles.includes(u.role)) redirect(homeFor(u.role));
  return u;
}
