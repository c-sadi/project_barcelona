import { NextResponse, type NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/serveur/admin";
import { lancerMoteur } from "@/lib/serveur/github";

/**
 * Appelé par la base (pg_net, fonction private.prevenir_moteur) à la place des webhooks n8n :
 * nouvelle version à sous-titrer, régénération, « Relancer », style enregistré, alerte à envoyer.
 *
 * L'appel n'est pas authentifié (la base n'envoie aucun secret) : on ne fait donc JAMAIS confiance au
 * contenu reçu. La route vérifie dans la base, avec la clé secrète, qu'il y a vraiment du travail en
 * attente, puis lance le moteur sur GitHub Actions. Sans travail en attente, rien n'est lancé.
 * GitHub ne garde qu'un passage en attente à la fois (groupe « oncue-moteur ») : les appels rapprochés
 * se regroupent, et chaque passage traite tout ce qui attend.
 */
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function existe(requete: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await requete;
  if (error) throw error;
  return (count ?? 0) > 0;
}

export async function POST(request: NextRequest) {
  const corps = (await request.json().catch(() => ({}))) as { evenement?: string; brand_id?: string };
  let db;
  try {
    db = supabaseAdmin();
  } catch (e) {
    console.error(e);
    return NextResponse.json({ lance: false, raison: "Moteur non configuré" }, { status: 503 });
  }
  const tete = { count: "exact" as const, head: true };

  try {
    // Style enregistré sur le site : appliqué tout de suite à cette marque (puis le reste en attente)
    if (corps.evenement === "style" && corps.brand_id && UUID.test(corps.brand_id)) {
      if (await existe(db.from("brands").select("id", tete).eq("id", corps.brand_id).eq("style_sync", "update_pending"))) {
        return NextResponse.json(await lancerMoteur("style", { brand_id: corps.brand_id }));
      }
    }
    const enAttente =
      (await existe(db.from("video_versions").select("id", tete).eq("subtitle_state", "pending"))) ||
      (await existe(db.from("videos").select("id", tete).eq("regen_state", "pending"))) ||
      (await existe(db.from("rerender_requests").select("id", tete).eq("state", "pending"))) ||
      (await existe(db.from("brands").select("id", tete).eq("style_sync", "update_pending"))) ||
      (await existe(db.from("alertes_courriel").select("id", tete).is("envoye_at", null)));
    if (!enAttente) return NextResponse.json({ lance: false, raison: "Rien en attente" });
    return NextResponse.json(await lancerMoteur("plateforme"));
  } catch (e) {
    console.error("Vérification du travail en attente impossible :", e);
    return NextResponse.json({ lance: false, raison: "Base injoignable" }, { status: 502 });
  }
}
