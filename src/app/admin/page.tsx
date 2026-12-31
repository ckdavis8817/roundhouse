import { Admin } from "@/components/desk/admin";
import { Frame } from "@/components/desk/frame";
import { guard } from "@/lib/guard";

export const metadata = { title: "Security" };
export default async function Page() {
  const u = await guard(["ADMIN"]);
  return <Frame me={{ name: u.name, role: u.role }} here="/admin"><Admin myId={u.id} /></Frame>;
}
