import { RoundApp } from "@/components/round/app";
import { guard } from "@/lib/guard";

/** An empty shell on purpose: the phone keeps a copy of this HTML, so it must never contain patient data. */
export default async function Round() {
  await guard(["PROVIDER", "GROUP_LEAD"]);
  return <RoundApp />;
}
