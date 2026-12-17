import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_KEY, SUPABASE_URL } from "./supabaseConfig";

export { SUPABASE_KEY, SUPABASE_URL };

// Session stockée dans des cookies : le middleware (côté serveur) la lit pour protéger les pages.
export const supabase = createBrowserClient(SUPABASE_URL, SUPABASE_KEY);

/** Limite du forfait gratuit Supabase */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
