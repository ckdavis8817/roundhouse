import { route } from "@/lib/api";

export const GET = route(["PROVIDER", "GROUP_LEAD", "BILLER", "ADMIN"], async ({ user }) => ({ id: user.id, name: user.name, role: user.role }));
