/**
 * Offres Oncue. Les limites sont appliquées par la base (migrations 0004 et 0016) ;
 * ce fichier sert à les afficher. Les offres limitent le nombre de vidéos en stock
 * (les vidéos archivées ne comptent pas).
 */
import type { Plan } from "./types";

export const PLAN_LABEL: Record<Plan, string> = {
  createur: "Créateur",
  studio: "Studio",
  agence: "Agence",
  sur_mesure: "Sur-mesure",
};

export const PLANS: { id: Plan; cible: string; places: string; videos: string; styles: string; invites: string }[] = [
  { id: "createur", cible: "Créateur de contenu", places: "1", videos: "20", styles: "1 style, modifiable 2 fois / mois", invites: "Non" },
  { id: "studio", cible: "Petite agence (1 à 5 monteurs)", places: "5", videos: "40", styles: "Illimités (1 par client)", invites: "Illimités" },
  { id: "agence", cible: "Grande agence (6 à 15 monteurs)", places: "15", videos: "120", styles: "Illimités (1 par client)", invites: "Illimités" },
  { id: "sur_mesure", cible: "Plus de 120 vidéos, groupe, marque blanche", places: "Selon contrat", videos: "Selon contrat", styles: "Illimités", invites: "Illimités" },
];

/** Nombre de vidéos en stock de chaque offre (mêmes valeurs que la base ; null = selon contrat) */
export const PLAN_VIDEOS: Record<Plan, number | null> = { createur: 20, studio: 40, agence: 120, sur_mesure: null };

/** Rôles : noms affichés dans les offres (admin, éditeur, invité) */
export const ROLE_OFFER_LABEL = { founder: "Admin", monteur: "Éditeur", client: "Invité" } as const;
