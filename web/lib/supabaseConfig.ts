// Clé « publishable » : prévue pour être utilisée dans le navigateur.
// La sécurité repose sur les règles d'accès (RLS) définies dans la base.
// Les deux valeurs viennent des variables d'environnement (.env.local en local, Vercel en ligne).
// Next.js remplace process.env.NEXT_PUBLIC_… à la compilation : il faut les écrire en toutes lettres.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const cle = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !cle) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY doivent être définies (voir web/.env.example).");
}
export const SUPABASE_URL: string = url;
export const SUPABASE_KEY: string = cle;
