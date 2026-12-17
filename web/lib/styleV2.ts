/**
 * Style de sous-titres de l'éditeur (mêmes réglages que Submagic).
 *
 * Stockage : colonne brands.style (JSON) = { style, skill_md, editor }.
 *  - `style`    : format du robot (table Clients.style), recopié par n8n. On ne retire jamais de clé existante.
 *  - `skill_md` : consignes pour l'agent (inchangé).
 *  - `editor`   : réglages de l'éditeur (ce fichier), avec un numéro de `version`.
 *
 * Tous les réglages sont rendus par le robot (render.py, réglages Oncue).
 */
import { z } from "zod";
import { FONTS, slug, type FontKey } from "./captionStyle";

export const STYLE_VERSION = 3;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Couleur au format #RRGGBB");
const fontKeys = Object.keys(FONTS) as [FontKey, ...FontKey[]];

export const StyleV2 = z.object({
  version: z.number().int().default(STYLE_VERSION).transform(() => STYLE_VERSION),
  /** Nombre de mots affichés à la fois */
  motsAffiches: z.number().int().min(1).max(10).default(6),
  police: z
    .object({
      font: z.enum(fontKeys).default("inter-bold"),
      taille: z.number().int().min(36).max(110).default(64),
      casse: z.enum(["phrase", "majuscules", "minuscules"]).default("phrase"),
      /** Police importée (bucket « fonts ») : remplace la famille choisie ; `font` sert de secours */
      importee: z.object({ nom: z.string().min(1).max(60), url: z.string().url() }).nullable().default(null),
    })
    .default({}),
  /** Position du centre du bloc, en % de la hauteur et de la largeur de l'image */
  position: z
    .object({
      verticale: z.number().int().min(5).max(95).default(73),
      horizontale: z.number().int().min(5).max(95).default(50),
    })
    .default({}),
  couleurs: z
    .object({
      texte: hex.default("#FFFFFF"),
      /** Mots pas encore prononcés (animation mot à mot) */
      inactif: hex.default("#FFFFFF"),
      motsCles: z.boolean().default(true),
      principale: hex.default("#3070C8"),
      deuxieme: hex.default("#FFFFFF"),
      troisieme: hex.default("#FFFFFF"),
    })
    .default({}),
  motsCles: z
    .object({
      echelle: z.number().min(1).max(1.8).default(1.3),
      maxParBloc: z.number().int().min(1).max(3).default(1),
    })
    .default({}),
  contour: z
    .object({
      actif: z.boolean().default(false),
      epaisseur: z.enum(["fin", "moyen", "epais"]).default("moyen"),
      couleur: hex.default("#000000"),
    })
    .default({}),
  ombre: z
    .object({
      active: z.boolean().default(true),
      taille: z.enum(["petite", "moyenne", "grande"]).default("moyenne"),
      couleur: hex.default("#000000"),
    })
    .default({}),
  emojis: z.boolean().default(false),
  lignes: z
    .object({
      retourLigne: z.boolean().default(true),
      /** Nombre de lignes maximum d'un sous-titre (1 à 3). Absent : 2 si retourLigne, sinon 1 */
      nombre: z.number().int().min(1).max(3).optional(),
      ponctuation: z.boolean().default(true),
      silences: z.boolean().default(false),
    })
    .default({}),
  /** Police des mots-clés (robot : police.famille_mot_cle, mots-clés en gras) */
  policeSecondaire: z
    .object({ actif: z.boolean().default(false), font: z.enum(fontKeys).default("montserrat-medium") })
    .default({}),
  /** Texte mis en valeur (Submagic : « Emphasized text ») */
  miseEnValeur: z
    .object({
      actif: z.boolean().default(false),
      animation: z.enum(["aucune", "pop", "rebond", "zoom"]).default("aucune"),
      couleur: hex.default("#FFFFFF"),
      fond: hex.default("#FF1010"),
      ombre: z.boolean().default(true),
    })
    .default({}),
  animations: z
    .object({
      actif: z.boolean().default(true),
      bloc: z.enum(["aucune", "fondu", "glissement", "pop"]).default("fondu"),
      mot: z.enum(["aucune", "fondu", "pop", "karaoke", "rebond"]).default("aucune"),
      variantes: z.boolean().default(false),
    })
    .default({}),
});

export type StyleV2 = z.infer<typeof StyleV2>;
export const DEFAULT_STYLE: StyleV2 = StyleV2.parse({});

/** Nombre de lignes maximum d'un sous-titre (réglage « Lignes » de l'éditeur) */
export const nbLignes = (s: StyleV2) => s.lignes.nombre ?? (s.lignes.retourLigne ? 2 : 1);

/** Familles de polices proposées (uniquement celles présentes chez le robot) et leurs graisses. */
export const FAMILIES: { label: string; weights: { label: string; font: FontKey }[] }[] = [
  { label: "Inter", weights: [{ label: "Medium", font: "inter-medium" }, { label: "Bold", font: "inter-bold" }] },
  { label: "Inter Tight", weights: [{ label: "Black", font: "inter-tight-black" }] },
  { label: "Montserrat", weights: [{ label: "Medium", font: "montserrat-medium" }] },
  { label: "Circular", weights: [{ label: "Bold", font: "circular-bold" }] },
  { label: "Halyard Display", weights: [{ label: "Medium", font: "halyard-medium" }] },
];
export const familyOf = (font: FontKey) => FAMILIES.find((f) => f.weights.some((w) => w.font === font)) ?? FAMILIES[0];

/** Ombre : taille → valeurs du robot */
const SHADOW = { petite: { flou_px: 2, decalage_px: 1 }, moyenne: { flou_px: 4, decalage_px: 2 }, grande: { flou_px: 8, decalage_px: 4 } } as const;
/** Contour : épaisseur en px (sur 1080 de large) */
export const STROKE_PX = { fin: 2, moyen: 4, epais: 7 } as const;

/** Lit ce qui est stocké dans brands.style (n'importe quelle forme) et renvoie un style valide. */
export function readStyle(stored: unknown): { style: StyleV2; source: "editeur" | "ancien" | "defaut" } {
  const pack = typeof stored === "string" ? safeJson(stored) : stored;
  const p = (pack ?? {}) as { editor?: unknown; style?: Record<string, unknown> };
  if (p.editor) {
    const r = StyleV2.safeParse(p.editor);
    if (r.success) return { style: r.data, source: "editeur" };
  }
  if (p.style && typeof p.style === "object") return { style: fromRobot(p.style), source: "ancien" };
  return { style: DEFAULT_STYLE, source: "defaut" };
}

const safeJson = (s: string) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

const pct = (v: unknown, total: number) => (typeof v === "number" ? Math.round((v / total) * 100) : undefined);

/** Format du robot → éditeur (styles créés avant l'éditeur). Une valeur absente ou invalide prend le défaut. */
function fromRobot(r: Record<string, unknown>): StyleV2 {
  const g = (o: unknown, k: string) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined);
  const police = g(r, "police");
  const couleurs = g(r, "couleurs");
  const mc = g(r, "mots_cles");
  const mep = g(r, "mise_en_page");
  const anim = g(r, "animation");
  const ombre = g(r, "ombre");
  const flou = g(ombre, "flou_px");
  const font = (Object.keys(FONTS) as FontKey[]).find((k) => FONTS[k].nom_ass === g(police, "nom_ass")) ?? "inter-bold";
  const lignes = g(mep, "lignes_max");
  const fade = g(anim, "duree_fade_ms");
  const mode = g(anim, "mode");
  const contour = g(r, "contour");
  const fmc = g(police, "famille_mot_cle");
  const fontMc = (Object.keys(FONTS) as FontKey[]).find((k) => FONTS[k].famille === fmc);
  const mv = g(r, "mise_en_valeur");
  const contenu = g(r, "contenu");
  const url = g(police, "url");
  const raw = {
    motsAffiches: g(mep, "mots_max_par_bloc"),
    police: {
      font,
      taille: g(police, "taille_px"),
      casse: g(police, "casse"),
      importee: typeof url === "string" && url ? { nom: String(g(police, "famille") || "Police importée"), url } : null,
    },
    position: { verticale: pct(g(mep, "centre_bloc_y_px"), 1920), horizontale: pct(g(mep, "centre_x_px"), 1080) },
    couleurs: {
      texte: g(couleurs, "texte"),
      inactif: g(couleurs, "texte_inactif"),
      motsCles: g(mc, "actif"),
      principale: g(couleurs, "mot_cle_accent"),
      deuxieme: g(couleurs, "mot_cle_principal"),
      troisieme: g(couleurs, "mot_cle_secondaire"),
    },
    motsCles: { echelle: g(mc, "echelle"), maxParBloc: g(mc, "max_par_bloc") },
    ombre: {
      active: g(ombre, "active"),
      couleur: g(ombre, "couleur"),
      taille: typeof flou === "number" ? (flou <= 2 ? "petite" : flou >= 7 ? "grande" : "moyenne") : undefined,
    },
    contour:
      contour && typeof contour === "object"
        ? {
            actif: true,
            couleur: g(contour, "couleur"),
            epaisseur: ((n) => (typeof n !== "number" ? undefined : n <= 3 ? "fin" : n >= 6 ? "epais" : "moyen"))(g(contour, "epaisseur_px")),
          }
        : { actif: false },
    policeSecondaire: fontMc ? { actif: true, font: fontMc } : { actif: false },
    lignes: {
      retourLigne: typeof lignes === "number" ? lignes > 1 : undefined,
      nombre: typeof lignes === "number" ? Math.min(3, Math.max(1, Math.round(lignes))) : undefined,
      ponctuation: g(contenu, "ponctuation"),
      silences: g(contenu, "afficher_silences"),
    },
    emojis: g(contenu, "emojis"),
    miseEnValeur: mv && typeof mv === "object"
      ? { actif: g(mv, "actif"), animation: g(mv, "animation"), couleur: g(mv, "couleur_texte"), fond: g(mv, "couleur_fond"), ombre: g(mv, "ombre") }
      : undefined,
    animations: {
      actif: true,
      bloc: typeof g(anim, "bloc") === "string"
        ? g(anim, "bloc")
        : mode === "statique" || mode === undefined ? (typeof fade === "number" && fade <= 0 ? "aucune" : "fondu") : "aucune",
      mot: mode === "progressive" ? "fondu" : mode === "pop" ? "pop" : mode === "karaoke" ? "karaoke" : mode === "rebond" ? "rebond" : "aucune",
      variantes: g(anim, "variantes"),
    },
  };
  // Champ par champ : une valeur invalide est remplacée par le défaut au lieu de tout rejeter.
  const clean = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>; // retire les undefined
  const r2 = StyleV2.safeParse(clean);
  if (r2.success) return r2.data;
  const out = structuredClone(DEFAULT_STYLE) as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(clean)) {
    if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        const trial = structuredClone(out) as Record<string, Record<string, unknown>>;
        trial[key][k] = v;
        if (StyleV2.safeParse(trial).success) (out[key] as Record<string, unknown>)[k] = v;
      }
    } else {
      const trial = { ...out, [key]: value };
      if (StyleV2.safeParse(trial).success) out[key] = value;
    }
  }
  return StyleV2.parse(out);
}

/**
 * Éditeur → format du robot. On part de l'ancien style stocké (s'il existe) pour conserver
 * toutes ses clés (genres, impact, zone sûre…) et on ne remplace que ce que l'éditeur gère.
 */
export function toRobot(name: string, s: StyleV2, previous?: Record<string, unknown> | null) {
  const f = FONTS[s.police.font];
  const base: Record<string, unknown> = previous && typeof previous === "object" ? structuredClone(previous) : {};
  const sub = (k: string) => ({ ...((base[k] as Record<string, unknown>) ?? {}) });
  const anim = sub("animation");
  const fade = typeof anim.duree_fade_ms === "number" && anim.duree_fade_ms > 0 ? anim.duree_fade_ms : 80;
  // Modes du robot : statique (bloc seul), progressive (mots en fondu), pop, karaoke, rebond.
  const MOT: Record<string, string> = { fondu: "progressive", pop: "pop", karaoke: "karaoke", rebond: "rebond" };
  const modeMot = s.animations.actif ? MOT[s.animations.mot] : undefined;
  const bloc = s.animations.actif ? s.animations.bloc : "aucune";
  const imp = s.police.importee;
  const fmc = s.policeSecondaire.actif ? FONTS[s.policeSecondaire.font].famille : null;
  return {
    code: slug(name).toUpperCase() || "CLIENT",
    client: name.trim(),
    genre: "corporate",
    version: "1.0",
    format: "mobile_9_16",
    resolution: [1080, 1920],
    mesure_exacte: true,
    genres_autorises: ["corporate", "impact", "karaoke"],
    impact: { echelle: 1.3, effets_defaut: ["agrandi"], effets_autorises: ["gras", "agrandi", "capitales"] },
    zone_sure: { bas_px: 420, haut_px: 250, cotes_px: 120 },
    ...base,
    police: {
      ...sub("police"),
      famille: f.famille,
      fichier: f.fichier,
      graisse: f.graisse,
      nom_ass: f.nom_ass,
      fallback: f.fallback,
      fichier_fallback: f.fichier_fallback,
      taille_px: s.police.taille,
      casse: s.police.casse,
      famille_mot_cle: fmc,
      // Police importée : le robot la télécharge et lit son vrai nom ; la police choisie reste le secours.
      url: imp ? imp.url : null,
      ...(imp ? { famille: imp.nom, nom_ass: imp.nom } : {}),
    },
    couleurs: {
      ...sub("couleurs"),
      texte: s.couleurs.texte.toUpperCase(),
      texte_inactif: s.couleurs.inactif.toUpperCase(),
      mot_cle_accent: s.couleurs.principale.toUpperCase(),
      mot_cle_principal: s.couleurs.deuxieme.toUpperCase(),
      mot_cle_secondaire: s.couleurs.troisieme.toUpperCase(),
    },
    mots_cles: {
      frequence: "environ 1 bloc sur 3",
      ...sub("mots_cles"),
      actif: s.couleurs.motsCles,
      ...(fmc ? { gras: true } : {}),
      echelle: s.motsCles.echelle,
      max_par_bloc: s.motsCles.maxParBloc,
      // Troisième couleur différente : les trois couleurs de mots-clés alternent
      couleurs_tournantes: s.couleurs.motsCles && s.couleurs.troisieme.toUpperCase() !== s.couleurs.deuxieme.toUpperCase(),
    },
    mise_en_valeur: {
      actif: s.miseEnValeur.actif,
      couleur_texte: s.miseEnValeur.couleur.toUpperCase(),
      couleur_fond: s.miseEnValeur.fond.toUpperCase(),
      ombre: s.miseEnValeur.ombre,
      animation: s.miseEnValeur.animation,
    },
    ombre: {
      active: s.ombre.active,
      couleur: s.ombre.couleur.toUpperCase(),
      ...SHADOW[s.ombre.taille],
      opacite: typeof sub("ombre").opacite === "number" ? sub("ombre").opacite : 0.6,
    },
    contour: s.contour.actif ? { epaisseur_px: STROKE_PX[s.contour.epaisseur], couleur: s.contour.couleur.toUpperCase() } : null,
    contenu: {
      espace_insecable_avant: "?!:;",
      chiffres_en_chiffres: true,
      ...sub("contenu"),
      emojis: s.emojis,
      afficher_silences: s.lignes.silences,
      ponctuation: s.lignes.ponctuation,
    },
    animation: {
      ...anim,
      mode: modeMot ?? "statique",
      bloc,
      variantes: s.animations.actif && s.animations.variantes,
      duree_fade_ms: bloc !== "aucune" || modeMot ? fade : 0,
    },
    mise_en_page: {
      interligne: 1.05,
      largeur_max_px: 840,
      ...sub("mise_en_page"),
      lignes_max: nbLignes(s),
      centre_x_px: Math.round((s.position.horizontale / 100) * 1080),
      centre_bloc_y_px: Math.round((s.position.verticale / 100) * 1920),
      mots_max_par_bloc: s.motsAffiches,
    },
  };
}

/** Ancien format de choix (pour générer une fiche de consignes à la création d'un client). */
export function legacyChoices(s: StyleV2) {
  return {
    font: s.police.font,
    textColor: s.couleurs.texte,
    keywords: s.couleurs.motsCles,
    keywordColor: s.couleurs.principale,
    position: s.position.verticale < 38 ? "haut" : s.position.verticale < 62 ? "milieu" : "bas",
    animation: s.animations.actif && s.animations.mot !== "aucune" ? "mot_a_mot" : "bloc",
    shadow: s.ombre.active,
  } as const;
}

/** Modèles de départ (tuiles). */
export const PRESETS: { id: string; label: string; hint: string; style: StyleV2 }[] = [
  { id: "sobre", label: "Sobre", hint: "Corporate, discret", style: DEFAULT_STYLE },
  {
    id: "impact",
    label: "Impact",
    hint: "Majuscules, contour, mots qui « pop »",
    style: StyleV2.parse({
      motsAffiches: 3,
      police: { font: "inter-tight-black", taille: 80, casse: "majuscules" },
      position: { verticale: 60 },
      couleurs: { principale: "#FFD400" },
      motsCles: { echelle: 1.3 },
      contour: { actif: true, epaisseur: "epais", couleur: "#000000" },
      ombre: { active: false },
      animations: { bloc: "aucune", mot: "pop" },
    }),
  },
  {
    id: "karaoke",
    label: "Karaoké",
    hint: "Le mot prononcé s'allume",
    style: StyleV2.parse({
      motsAffiches: 3,
      police: { font: "inter-bold", taille: 72, casse: "majuscules" },
      couleurs: { inactif: "#B8B8B8", principale: "#FFD400" },
      contour: { actif: true, epaisseur: "epais", couleur: "#000000" },
      ombre: { active: false },
      animations: { bloc: "aucune", mot: "karaoke" },
    }),
  },
  {
    id: "elegant",
    label: "Élégant",
    hint: "Fine, centrée",
    style: StyleV2.parse({
      police: { font: "halyard-medium", taille: 58 },
      position: { verticale: 50 },
      couleurs: { texte: "#F5F1E8", inactif: "#F5F1E8", principale: "#C9A96E", deuxieme: "#F5F1E8", troisieme: "#F5F1E8" },
      ombre: { taille: "grande" },
    }),
  },
];
