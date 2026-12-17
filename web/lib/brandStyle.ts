/**
 * Lecture et enregistrement du style de sous-titres d'un client (workspace).
 *
 * - `styles` (une ligne « par défaut » par client) garde le style de l'éditeur ; chaque modification
 *   ajoute une version dans `style_versions` (écrite par la base).
 * - `brands.style` reçoit en plus le format du robot : c'est ce que n8n recopie dans Clients.style.
 *   `style_sync` passe à `update_pending` (ou reste `pending` si le client n'existe pas encore chez le robot).
 */
import { supabase } from "./supabase";
import { buildSkillMd } from "./captionStyle";
import { StyleV2, legacyChoices, readStyle, toRobot } from "./styleV2";

type Pack = { style?: Record<string, unknown>; skill_md?: string; editor?: unknown } & Record<string, unknown>;
const parsePack = (v: unknown): Pack | null => {
  if (!v) return null;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as Pack;
    } catch {
      return null;
    }
  }
  return v as Pack;
};

export type BrandStyle = { style: StyleV2; styleId: string | null; source: "editeur" | "ancien" | "defaut"; sync: string | null };

export async function loadBrandStyle(brandId: string): Promise<BrandStyle | null> {
  const [b, st] = await Promise.all([
    supabase.from("brands").select("style,style_sync").eq("id", brandId).maybeSingle(),
    supabase.from("styles").select("id,data").eq("brand_id", brandId).eq("is_default", true).maybeSingle(),
  ]);
  if (b.error || !b.data) return null;
  const row = st.data as { id: string; data: unknown } | null;
  const parsed = row ? StyleV2.safeParse(row.data) : null;
  if (row && parsed?.success) return { style: parsed.data, styleId: row.id, source: "editeur", sync: b.data.style_sync };
  const legacy = readStyle(b.data.style);
  return { style: legacy.style, styleId: row?.id ?? null, source: legacy.source, sync: b.data.style_sync };
}

export type StyleVersion = { id: string; data: unknown; created_by: string | null; created_at: string };

export async function listVersions(styleId: string): Promise<StyleVersion[]> {
  const { data } = await supabase
    .from("style_versions")
    .select("id,data,created_by,created_at")
    .eq("style_id", styleId)
    .order("created_at", { ascending: false })
    .limit(30);
  return (data ?? []) as StyleVersion[];
}

/** Pack complet pour brands.style (format robot + consignes + éditeur). */
export function buildPack(name: string, s: StyleV2, previous?: Pack | null) {
  return {
    ...(previous ?? {}),
    style: toRobot(name, s, previous?.style ?? null),
    skill_md: previous?.skill_md ?? buildSkillMd(name, legacyChoices(s)),
    editor: s,
  };
}

/** Enregistre le style d'un client existant. Renvoie un message d'erreur, ou null si tout va bien. */
export async function saveBrandStyle(brandId: string, input: StyleV2): Promise<string | null> {
  const parsed = StyleV2.safeParse(input);
  if (!parsed.success) return `Style invalide : ${parsed.error.issues[0]?.message ?? "valeur incorrecte"}`;
  const s = parsed.data;

  const { data: brand, error } = await supabase.from("brands").select("id,name,style,style_sync").eq("id", brandId).maybeSingle();
  if (error || !brand) return "Client introuvable.";
  const pack = buildPack(brand.name, s, parsePack(brand.style));
  const style_sync = brand.style_sync === "pending" ? "pending" : "update_pending";
  const up = await supabase.from("brands").update({ style: pack, style_sync }).eq("id", brandId);
  if (up.error) return "Enregistrement impossible.";

  const cur = await supabase.from("styles").select("id").eq("brand_id", brandId).eq("is_default", true).maybeSingle();
  const res = cur.data
    ? await supabase.from("styles").update({ data: s }).eq("id", (cur.data as { id: string }).id)
    : await supabase.from("styles").insert({ brand_id: brandId, name: "Style principal", data: s, is_default: true });
  return res.error ? "Le style a été envoyé au robot, mais l'historique n'a pas pu être mis à jour." : null;
}

/** Historique du style d'un nouveau client (son style est déjà dans brands.style). */
export async function recordInitialStyle(brandId: string, s: StyleV2) {
  await supabase.from("styles").insert({ brand_id: brandId, name: "Style principal", data: s, is_default: true });
}
