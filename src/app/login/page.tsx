import { redirect } from "next/navigation";
import { homeFor } from "@/lib/guard";
import { currentUser } from "@/lib/session";
import { LoginForm } from "./form";

export default async function Login() {
  const u = await currentUser(null, false);
  if (u) redirect(homeFor(u.role));
  return <LoginForm demo={process.env.DEMO_MODE === "true"} />;
}
