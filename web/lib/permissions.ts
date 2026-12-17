/**
 * Matrice des droits (miroir de l'interface). La vraie protection est dans la base (règles RLS,
 * supabase/migrations/0001_organisations_roles.sql) : ce fichier sert seulement à masquer
 * ce qu'un rôle ne peut pas faire. Documentation : docs/roles.md
 */
export type Role = "oncue" | "founder" | "monteur" | "client";

export type Action =
  | "upload" // importer une vidéo ou une nouvelle version
  | "createWorkspace" // créer un workspace client
  | "editStyle" // modifier les styles de sous-titres
  | "approve" // valider / annuler la validation
  | "setStatus" // changer le statut
  | "regenerate" // relancer un rendu
  | "deleteVideo" // supprimer une vidéo ou une version
  | "editMedia" // changer la miniature
  | "resolveComment" // marquer un commentaire résolu
  | "comment" // commenter et répondre
  | "download" // télécharger une vidéo
  | "manageTeam" // assigner les monteurs
  | "organize"; // créer, renommer des dossiers projets et y ranger les vidéos

const MATRIX: Record<Role, Action[]> = {
  oncue: ["upload", "createWorkspace", "editStyle", "approve", "setStatus", "regenerate", "deleteVideo", "editMedia", "resolveComment", "comment", "download", "manageTeam", "organize"],
  founder: ["upload", "createWorkspace", "editStyle", "approve", "setStatus", "regenerate", "deleteVideo", "editMedia", "resolveComment", "comment", "download", "manageTeam", "organize"],
  monteur: ["upload", "editStyle", "approve", "setStatus", "regenerate", "deleteVideo", "editMedia", "resolveComment", "comment", "download", "organize"],
  client: ["comment", "download"],
};

export const ROLE_LABEL: Record<Role, string> = {
  oncue: "Oncue",
  founder: "Founder",
  monteur: "Monteur",
  client: "Client",
};

export function can(role: Role | null | undefined, action: Action) {
  return !!role && MATRIX[role].includes(action);
}
