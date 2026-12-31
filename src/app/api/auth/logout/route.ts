import { route } from "@/lib/api";
import { log } from "@/lib/audit-log";
import { db } from "@/lib/db";
import { endSession } from "@/lib/session";

export const POST = route(["PROVIDER", "GROUP_LEAD", "BILLER", "ADMIN"], async ({ user }) => {
  await log(db, user, "LOGOUT");
  await endSession(user.sessionId);
});
