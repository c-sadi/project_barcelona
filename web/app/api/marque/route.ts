import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabaseConfig";
import { supabaseAdmin } from "@/lib/serveur/admin";
import { lancerMoteur } from "@/lib/serveur/github";

/**
 * Marque sans style de sous-titres (remplace le formulaire Gmail de n8n).
 * Le moteur met la version en pause (subtitle_state = attente_marque) et envoie à l'équipe un lien
 * /marque/<jeton>. Choix : continuer avec le style par défaut, créer le style de la marque, arrêter.
 * Réservé aux personnes connectées qui peuvent modifier ce workspace (Oncue, founder, monteur affecté).
 */
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS = ["continuer", "creer", "arreter"] as const;

type Decision = {
  video_id: string; version_id: string | null; marque: string | null; action: string | null;
  nom: string | null; alias: string[] | null; couleur: string | null;
};

/** Vérifie la session et le droit de modifier la vidéo ; renvoie la décision, ou une réponse d'erreur. */
async function autoriser(request: NextRequest, jeton: string | null) {
  if (!jeton || !UUID.test(jeton)) return { erreur: NextResponse.json({ error: "Lien invalide." }, { status: 400 }) };
  const session = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} },
  });
  const { data } = await session.auth.getUser();
  if (!data.user || data.user.is_anonymous) {
    return { erreur: NextResponse.json({ error: "Connexion requise." }, { status: 401 }) };
  }
  const db = supabaseAdmin();
  const { data: d } = await db.from("decisions_marque")
    .select("video_id,version_id,marque,action,nom,alias,couleur").eq("jeton", jeton).maybeSingle<Decision>();
  if (!d) return { erreur: NextResponse.json({ error: "Lien inconnu ou expiré." }, { status: 404 }) };
  // Droits vérifiés avec la session de la personne (règles RLS de la base)
  const { data: role } = await session.from("memberships").select("role").eq("user_id", data.user.id).maybeSingle<{ role: string }>();
  const { data: video } = await session.from("videos").select("id,title").eq("id", d.video_id).maybeSingle<{ id: string; title: string }>();
  if (!video || !role || !["oncue", "founder", "monteur"].includes(role.role)) {
    return { erreur: NextResponse.json({ error: "Seuls Oncue, les founders et les monteurs du workspace peuvent choisir." }, { status: 403 }) };
  }
  return { db, decision: d, video, userId: data.user.id };
}

export async function GET(request: NextRequest) {
  const r = await autoriser(request, request.nextUrl.searchParams.get("jeton"));
  if ("erreur" in r) return r.erreur;
  const { decision: d, video } = r;
  return NextResponse.json({ titre: video.title, video_id: video.id, marque: d.marque, action: d.action, nom: d.nom });
}

export async function POST(request: NextRequest) {
  const corps = (await request.json().catch(() => ({}))) as {
    jeton?: string; action?: string; nom?: string; alias?: string; couleur?: string;
  };
  const r = await autoriser(request, corps.jeton ?? null);
  if ("erreur" in r) return r.erreur;
  const { db, decision: d, userId } = r;
  if (d.action) return NextResponse.json({ error: "Une réponse a déjà été donnée pour cette vidéo." }, { status: 409 });

  let action = String(corps.action ?? "").toLowerCase() as (typeof ACTIONS)[number];
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: "Choix invalide." }, { status: 400 });
  const nom = String(corps.nom ?? "").trim().slice(0, 80);
  // Création demandée sans nom de marque : on continue avec le style par défaut plutôt que de bloquer
  if (action === "creer" && !nom) action = "continuer";
  const alias = String(corps.alias ?? "").split(/[,;]+/).map((x) => x.trim()).filter(Boolean).slice(0, 20);
  const couleur = /^#[0-9a-fA-F]{6}$/.test(String(corps.couleur ?? "")) ? String(corps.couleur) : null;

  const maj = await db.from("decisions_marque")
    .update({ action, nom: action === "creer" ? nom : null, alias: action === "creer" ? alias : [],
              couleur: action === "creer" ? couleur : null, decided_by: userId, decided_at: new Date().toISOString() })
    .eq("video_id", d.video_id).is("action", null).select("video_id");
  if (maj.error || !maj.data?.length) {
    return NextResponse.json({ error: "Une réponse a déjà été donnée pour cette vidéo." }, { status: 409 });
  }
  await db.from("video_versions")
    .update({ subtitle_state: action === "arreter" ? "arrete" : "pending" })
    .eq("video_id", d.video_id).eq("subtitle_state", "attente_marque");
  if (action === "arreter") return NextResponse.json({ action, lance: false });
  return NextResponse.json({ action, ...(await lancerMoteur("plateforme")) });
}
