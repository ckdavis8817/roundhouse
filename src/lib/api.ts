import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { currentUser, type SessionUser } from "./session";

export class ApiError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}
export const notFound = () => new ApiError(404, "Not found");

/** The address added by our own proxy. Anything further left can be forged by the caller. */
export function clientIp(req: NextRequest) {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  const list = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()) ?? [];
  return hops > 0 ? (list.at(-hops) ?? null) : null;
}

export function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  return origin !== null && origin === (process.env.APP_ORIGIN || req.nextUrl.origin);
}

export const CLINICAL: Role[] = ["PROVIDER", "GROUP_LEAD"];
export const BACK_OFFICE: Role[] = ["BILLER"];

type Ctx = { params: Promise<Record<string, string>> };
type Handler = (a: { req: NextRequest; user: SessionUser; params: Record<string, string>; background: boolean }) => Promise<unknown>;

/** Every signed-in endpoint goes through here: origin check, session, role check, no-store. */
export const route = (roles: Role[], fn: Handler) => async (req: NextRequest, ctx: Ctx) => {
  try {
    if (req.method !== "GET" && !sameOrigin(req)) throw new ApiError(403, "Cross-site request refused");
    const background = req.headers.get("x-background") === "1";
    const user = await currentUser(clientIp(req), !background);
    if (!user) throw new ApiError(401, "Signed out. Sign in again.");
    if (!roles.includes(user.role)) throw new ApiError(403, "Your role can't do that");
    const out = await fn({ req, user, params: await ctx.params, background });
    if (out instanceof Response) return out;
    return NextResponse.json(out ?? { ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) { return errorResponse(e); }
};

export function errorResponse(e: unknown) {
  const headers = { "cache-control": "no-store" };
  if (e instanceof ApiError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status, headers });
  if (e instanceof z.ZodError) return NextResponse.json({ error: `Check the form: ${e.issues[0].path.join(".")} ${e.issues[0].message}` }, { status: 400, headers });
  if (e instanceof SyntaxError) return NextResponse.json({ error: "Bad request" }, { status: 400, headers });
  // Log the kind of failure, never the payload: messages can carry PHI.
  console.error("api error", e instanceof Error ? e.name : "unknown", (e as { code?: string })?.code ?? "", process.env.NODE_ENV === "production" ? "" : e);
  return NextResponse.json({ error: "Something broke on our side. Try again." }, { status: 500, headers });
}
