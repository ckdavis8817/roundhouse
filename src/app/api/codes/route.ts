import { route } from "@/lib/api";
import { searchCodes } from "@/lib/codes";
import { siblings } from "@/lib/services/billing";

export const GET = route(["PROVIDER", "GROUP_LEAD", "BILLER"], async ({ req }) => {
  const q = req.nextUrl.searchParams, near = q.get("siblingsOf"), kind = q.get("kind");
  if (near) return siblings(near);
  return searchCodes(q.get("q") ?? "", kind === "ICD10" || kind === "CPT" ? kind : undefined);
});
