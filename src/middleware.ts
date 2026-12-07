import { type NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

type CookieToSet = { name: string; value: string; options?: CookieOptions };

// Every authenticated route. The route-group layouts also gate access via
// requireStaff()/requireUser(); listing each prefix here lets the middleware
// bounce a signed-out visitor to /login before the page ever renders.
const APP_PREFIXES = [
  "/dashboard",
  "/providers",
  "/pipeline",
  "/credentials",
  "/jobs",
  "/facilities",
  "/licensing",
  "/reports",
  "/outreach",
  "/import",
  "/team",
  "/clinician",
  "/facility",
];

function signupRedirect(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("mode", "signup");
  return NextResponse.redirect(url);
}

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Public pages must still render when this environment has no Supabase
  // config. /signup is only a guessed URL, so it can redirect without auth.
  if (!supabaseUrl || !supabaseKey) {
    if (path === "/signup") return signupRedirect(request);
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    supabaseUrl,
    supabaseKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  let user: { id: string } | null = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {
    user = null;
  }

  const isAppRoute = APP_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));

  // /signup is a guessed URL, not a page. Send it to the real form.
  if (!user && path === "/signup") return signupRedirect(request);

  if (!user && isAppRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  if (user && (path === "/login" || path === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
