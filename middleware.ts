import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { verifyToken, SESSION_COOKIE } from "@/lib/auth";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Shortcut URLs only show the existing code-gated EDOKIN demo.
  const edokinPath = path === "/edokincasnik" ? "/edokinrozvoz/obsluha" : path === "/edokinkurier" ? "/edokinrozvoz/kurier" : null;
  if (edokinPath) {
    const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new NextResponse(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
    }
    return new NextResponse(null, {
      status: 307,
      headers: { ...headers, Location: new URL(edokinPath, request.url).href },
    });
  }
  if (path === "/Edokinrozvoz") return NextResponse.redirect(new URL("/edokinrozvoz", request.url), 307);
  if (path === "/edokinrozvoz" || path.startsWith("/edokinrozvoz/")) return NextResponse.next();
  // The driver portal validates its own distinct session and role on every API call.
  if (path === "/vodic" || path.startsWith("/vodic/") || path === "/api/vodic" || path === "/api/vodic-upozornenia" || path === "/api/vodic-upozornenia/hodina" || path === "/api/vodic-doklad" || path === "/api/vodic-prehlad" || path === "/api/vodic-obdobie" || path === "/api/vodic-fakturacia" || path === "/api/vodic-export" || path === "/api/vodic-sklad" || path === "/api/vodic-objednavky-kontrola") return NextResponse.next();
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
