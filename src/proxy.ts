import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Optional HTTP Basic Auth gate. Set SITE_PASSWORD to require a password before
 * anyone can use the proxy. Leave it unset to run the site wide open.
 *
 * Username is ignored; use any username with the configured password.
 */
export function proxy(request: NextRequest) {
  const password = process.env.SITE_PASSWORD;
  if (!password) return NextResponse.next();

  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const supplied = decoded.slice(decoded.indexOf(":") + 1);
      if (safeEqual(supplied, password)) return NextResponse.next();
    } catch {
      // Fall through to the 401 below.
    }
  }

  return new NextResponse("Authentication required.\n", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="Bare Proxy", charset="UTF-8"',
      "cache-control": "no-store",
    },
  });
}

export const config = {
  // Everything except the health check and Next.js build assets.
  matcher: ["/((?!api/health|_next/static|_next/image|favicon.ico).*)"],
};
