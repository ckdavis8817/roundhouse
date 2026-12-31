import { CLINICAL, route } from "@/lib/api";
import { takeBack } from "@/lib/services/handoff";

export const POST = route(CLINICAL, ({ user, params }) => takeBack(user, params.id));
