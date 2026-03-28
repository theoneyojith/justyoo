import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Routes that require an active session (userId cookie)
const PROTECTED_ROUTES = ["/dashboard", "/portfolio", "/kuberaa"];

// API routes that require auth
const PROTECTED_API = ["/api/kuberaa"];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const userId = request.cookies.get("userId")?.value;

  const isProtectedPage = PROTECTED_ROUTES.some(r => pathname.startsWith(r));
  const isProtectedApi  = PROTECTED_API.some(r => pathname.startsWith(r));

  // For demo/dev: if no userId cookie, set a default dev user so the app is usable
  // In production this would redirect to the main platform's login
  if ((isProtectedPage || isProtectedApi) && !userId) {
    // In dev mode: inject a dev userId so the app works without auth setup
    if (process.env.NODE_ENV === "development") {
      const response = NextResponse.next();
      response.cookies.set("userId", "dev-user-001", {
        path: "/",
        maxAge: 60 * 60 * 24 * 7, // 7 days
        httpOnly: false,
        sameSite: "lax",
      });
      return response;
    }
    // Production: redirect to main platform login
    const loginUrl = new URL("/onboarding", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Inject userId into API request headers for downstream use
  if (isProtectedApi && userId) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-user-id", userId);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/portfolio/:path*",
    "/kuberaa/:path*",
    "/api/kuberaa/:path*",
    "/onboarding/:path*",
  ],
};
