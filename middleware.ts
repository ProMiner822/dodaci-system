import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { verifyToken, SESSION_COOKIE } from "@/lib/auth";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/Edokinrozvoz") return NextResponse.redirect(new URL("/edokinrozvoz", request.url), 307);
  if (path === "/edokinrozvoz" || path.startsWith("/edokinrozvoz/")) return NextResponse.next();
  // The driver portal validates its own distinct session and role on every API call.
  if (path === "/vodic" || path.startsWith("/vodic/") || path === "/api/vodic" || path === "/api/vodic-doklad" || path === "/api/vodic-prehlad" || path === "/api/vodic-obdobie" || path === "/api/vodic-fakturacia" || path === "/api/vodic-export" || path === "/api/vodic-sklad" || path === "/api/vodic-objednavky-kontrola") return NextResponse.next();
  const token = request.cookies.get(SESSION_COOKIE)?.value;

  if (!token) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const payload = await verifyToken(token);
  if (!payload) {
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!login|api/auth|_next|favicon\\.ico|fonts|icons|sw\\.js|manifest\\.webmanifest).*)",
  ],
};
