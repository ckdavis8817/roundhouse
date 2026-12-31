import { Revenue } from "@/components/desk/analytics";
import { Frame } from "@/components/desk/frame";
import { guard } from "@/lib/guard";

export const metadata = { title: "Revenue" };
export default async function Page() {
  const u = await guard(["BILLER", "ADMIN", "GROUP_LEAD"]);
  return <Frame me={{ name: u.name, role: u.role }} here="/analytics"><Revenue /></Frame>;
}
