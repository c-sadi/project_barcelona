export type Status = "requires_validation" | "needs_review" | "changes" | "approved" | "failed";
export type Aspect = "9:16" | "16:9" | "1:1" | "4:5";

export type User = {
  id: string;
  email: string;
  name: string;
  initials: string;
  bg: string;
  fg: string;
};

export type TeamMember = { email: string; role: "admin" | "member"; created_at: string; profile?: User };

export type Brand = { id: string; name: string; organizationId?: string | null };

/** Agence (organisation) et son offre */
export type Org = { id: string; name: string; slug: string | null; plan: Plan };
export type Plan = "createur" | "studio" | "agence" | "sur_mesure";
/** Utilisation du mois en cours (fonction org_usage de la base) ; null = illimité */
export type Usage = {
  plan: Plan;
  places: number | null;
  places_used: number;
  videos: number | null;
  videos_used: number;
  invites: boolean;
  style_edits: number | null;
  style_edits_used: number;
  /** Stockage utilisé (octets) et limite de l'offre (Go), extension comprise */
  storage_used: number;
  storage_limit_gb: number;
  storage_base_gb: number;
  storage_max_gb: number;
};

/** Nœud de l'arborescence : marque (b::id) ou campagne (c::brandId::nom) */
/** archive : dossier « Archives » du workspace (vidéos archivées, régénération bloquée) */
export type Folder = { id: string; name: string; parentId: string | null; brandId: string; campaign: string | null; archive?: boolean };

export type Version = {
  id: string;
  v: number;
  path: string;
  thumbPath: string | null;
  thumb: string | null;
  duration: number;
  width: number | null;
  height: number | null;
  uploadedAt: string;
  uploadedBy: string | null;
  note: string | null;
};

export type Asset = {
  id: string;
  title: string;
  /** Vidéo d'exemple (démo) : jamais traitée par le robot, ses fichiers ne sont jamais supprimés */
  isDemo: boolean;
  brandId: string;
  brandName: string;
  campaign: string | null;
  folderId: string;
  duration: number;
  aspect: Aspect;
  thumb: string | null;
  status: Status;
  /** Régénération demandée : null, « pending » (en attente) ou « taken » (en cours côté n8n) */
  regenState: string | null;
  /** Date d'archivage : la vidéo est dans « Archives », ne compte plus dans l'offre et ne peut pas être régénérée */
  archivedAt: string | null;
  /** Vrai pendant qu'un traitement automatique tourne (sous-titrage ou régénération) : le tag affiche « En cours » */
  running: boolean;
  versions: Version[];
  reviewers: string[];
  approvedBy: string[];
  updatedAt: string;
  createdAt: string;
  createdBy: string | null;
  dueAt: string | null;
  /** Publications marquées sur les réseaux (fenêtre « Publier ») */
  publications: Publication[];
};

export type Reseau = "youtube" | "tiktok" | "instagram" | "linkedin";
export type Publication = { id: string; reseau: Reseau; lien: string | null; version: number; by: string | null; at: string };

export type Reply = { id: string; authorId: string; text: string; createdAt: string };

export type Comment = {
  id: string;
  assetId: string;
  version: number;
  authorId: string;
  time: number | null;
  x?: number;
  y?: number;
  text: string;
  createdAt: string;
  resolved: boolean;
  replies: Reply[];
};
