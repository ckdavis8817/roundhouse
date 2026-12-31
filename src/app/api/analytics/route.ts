import { route } from "@/lib/api";
import { getAnalytics } from "@/lib/services/analytics";

export const GET = route(["BILLER", "ADMIN", "GROUP_LEAD"], ({ req, user }) => getAnalytics(user, req.nextUrl.searchParams.get("days") === "30" ? 30 : 14));
