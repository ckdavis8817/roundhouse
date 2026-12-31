import { Billing } from "@/components/desk/billing";
import { Frame } from "@/components/desk/frame";
import { guard } from "@/lib/guard";

export const metadata = { title: "Superbills" };
export default async function Page() {
  const u = await guard(["BILLER", "ADMIN"]);
  return <Frame me={{ name: u.name, role: u.role }} here="/billing"><Billing /></Frame>;
}
