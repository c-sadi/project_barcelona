/**
 * Crée (ou met à jour) les 4 comptes de démo Oncue. — idempotent.
 *
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   DEMO_PASSWORD_ONCUE=... DEMO_PASSWORD_FOUNDER=... DEMO_PASSWORD_MONTEUR=... DEMO_PASSWORD_CLIENT=... \
 *   npx tsx scripts/seed-demo.ts
 *
 * Les mots de passe viennent UNIQUEMENT des variables d'environnement (jamais du code).
 * La clé service role ne doit jamais être mise dans le site ni dans le dépôt.
 * Ensuite : exécuter supabase/seed/demo_data.sql dans l'éditeur SQL de Supabase
 * (rôles, affectations, vidéos d'exemple).
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const ACCOUNTS = [
  { email: "demo-oncue@oncue.test", name: "Équipe Oncue", env: "DEMO_PASSWORD_ONCUE" },
  { email: "demo-founder@oncue.test", name: "Lorenzo", env: "DEMO_PASSWORD_FOUNDER" },
  { email: "demo-monteur@oncue.test", name: "Monteur démo", env: "DEMO_PASSWORD_MONTEUR" },
  { email: "demo-client@oncue.test", name: "Client Mazars", env: "DEMO_PASSWORD_CLIENT" },
];

async function main() {
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL manquante.");
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY manquante.");
  const missing = ACCOUNTS.filter((a) => !process.env[a.env]).map((a) => a.env);
  if (missing.length) throw new Error(`Mots de passe manquants : ${missing.join(", ")}`);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: list, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;

  for (const a of ACCOUNTS) {
    const password = process.env[a.env]!;
    const existing = list.users.find((u) => u.email === a.email);
    if (existing) {
      const r = await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
      if (r.error) throw r.error;
      console.log(`✓ ${a.email} mis à jour`);
    } else {
      const r = await admin.auth.admin.createUser({ email: a.email, password, email_confirm: true });
      if (r.error) throw r.error;
      console.log(`✓ ${a.email} créé`);
    }
  }
  console.log("\nÉtape suivante : exécuter supabase/seed/demo_data.sql dans l'éditeur SQL de Supabase.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
