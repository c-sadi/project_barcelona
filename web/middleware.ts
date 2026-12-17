import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabaseConfig";

/** Toutes les pages demandent une session, sauf /login et /api/moteur (appelée par la base, voir la route). */
export async function middleware(request: NextRequest) {
  // Appelée par la base (pg_net), sans session : la route vérifie elle-même le travail en attente.
  if (request.nextUrl.pathname === "/api/moteur") return NextResponse.next();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getUser() vérifie le jeton auprès de Supabase (et le rafraîchit si besoin)
  const { data } = await supabase.auth.getUser();
  const user = data.user && !data.user.is_anonymous ? data.user : null;
  const path = request.nextUrl.pathname;
  const isLogin = path.startsWith("/login");

  if (!user && !isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (user && isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  // Ni les fichiers statiques, ni les icônes, ni les logos
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|brand/|.*\\.(?:png|jpg|jpeg|svg|webp)$).*)"],
};
