import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { decideRoute } from "@/lib/auth/routes";

// Node runtime so the session's tokenVersion/status can be re-checked against Postgres on every request.
export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};

export default auth((req) => {
  const decision = decideRoute(req.nextUrl.pathname, req.auth?.user?.role ?? null, req.method);
  if (decision.kind === "unauthorized") {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }
  if (decision.kind === "forbidden") {
    return NextResponse.json({ error: "FORBIDDEN", message: "Auditors have read-only access." }, { status: 403 });
  }
  // Auth.js rewrites req.nextUrl/req.url to NEXTAUTH_URL's origin, which sent users to the wrong host whenever
  // that env var differs from the address actually being browsed (LAN IP, port, proxy). Use the real Host header.
  if (decision.kind === "redirect") {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
    const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
    return NextResponse.redirect(new URL(decision.to, `${proto}://${host}`));
  }
  return NextResponse.next();
});
