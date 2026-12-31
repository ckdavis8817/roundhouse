import { NextResponse, type NextRequest } from "next/server";

/** A fresh script nonce for every page, and signed-out visitors go to sign in. Real access checks happen in each route. */
export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path !== "/login" && !req.cookies.has("rh_session")) return NextResponse.redirect(new URL("/login", process.env.APP_ORIGIN || req.url));
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "media-src 'self' blob:",
    `connect-src 'self'${dev ? " ws:" : ""}`, "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  return res;
}
export const config = { matcher: ["/((?!api/|_next/|icons/|sw.js|manifest.webmanifest|favicon.ico).*)"] };
