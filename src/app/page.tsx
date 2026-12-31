import { redirect } from "next/navigation";
import { homeFor } from "@/lib/guard";
import { currentUser } from "@/lib/session";

export default async function Home() {
  const u = await currentUser(null, false);
  redirect(u ? homeFor(u.role) : "/login");
}
