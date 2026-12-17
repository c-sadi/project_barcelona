// Clé « publishable » : prévue pour être utilisée dans le navigateur (elle y est envoyée de toute façon).
// La sécurité repose sur les règles d'accès (RLS) définies dans la base, pas sur cette clé.
// Les variables d'environnement (.env.local en local, Vercel en ligne) sont prioritaires ;
// à défaut, on utilise notre projet Supabase (gzjh…). Ce ne sont PAS des secrets.
// La clé secrète (SUPABASE_SERVICE_KEY) ne figure jamais ici : uniquement dans les variables serveur.
// Next.js remplace process.env.NEXT_PUBLIC_… à la compilation : il faut les écrire en toutes lettres.
export const SUPABASE_URL: string =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://gzjhgraaonrutvbgjjbc.supabase.co";
export const SUPABASE_KEY: string =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_5W4P6gVdtSojXa1oqQidOQ_0TjiqMts";
