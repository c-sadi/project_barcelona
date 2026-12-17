import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/supabaseConfig";

/**
 * Client « service » (clé secrète SUPABASE_SERVICE_KEY). UNIQUEMENT dans les routes serveur (app/api/…) :
 * ce fichier ne doit jamais être importé par un composant affiché dans le navigateur.
 */
export function supabaseAdmin() {
  if (typeof window !== "undefined") throw new Error("Clé secrète interdite dans le navigateur.");
  const cle = process.env.SUPABASE_SERVICE_KEY;
  if (!cle) throw new Error("SUPABASE_SERVICE_KEY manquante (variable serveur Vercel).");
  return createClient(SUPABASE_URL, cle, { auth: { persistSession: false, autoRefreshToken: false } });
}
