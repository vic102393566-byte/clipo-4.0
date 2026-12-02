import { NextResponse, type NextRequest } from "next/server";
import { revalidateSession } from "@/lib/access";
import { SESSION_COOKIE, verifySession } from "@/lib/jwt";

const PROTECTED = [
  "/dashboard",
  "/criar",
  "/projetos",
  "/studio",
  "/agenda",
  "/conexoes",
  "/laboratorio",
  "/configuracoes",
  "/planos",
  "/admin",
];

function toLogin(req: NextRequest, pathname: string, reason?: string) {
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/" && pathname !== "/login") url.searchParams.set("next", pathname);
  if (reason) url.searchParams.set("motivo", reason);
  return NextResponse.redirect(url);
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const signed = await verifySession(token);
  // a valid signature is not enough: the subscription may have ended since login
  const verdict = signed ? await revalidateSession(signed) : null;
  const session = verdict?.ok ? verdict.session : null;
  const isProtected = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (token && !session) {
    // stale or revoked cookie: drop it so /login never bounces back to /dashboard
    const res = isProtected || pathname === "/" ? toLogin(req, pathname, verdict && !verdict.ok ? "acesso" : undefined) : NextResponse.next();
    res.cookies.delete(SESSION_COOKIE);
    return res;
  }
  if (isProtected && !session) return toLogin(req, pathname);
  if ((pathname === "/login" || pathname === "/") && session) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  if (pathname === "/" && !session) return toLogin(req, pathname);
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
