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
  if (decision.kind === "redirect") return NextResponse.redirect(new URL(decision.to, req.nextUrl.origin));
  return NextResponse.next();
});
