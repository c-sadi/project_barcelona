# Oncue. — Relecture de vidéos sous-titrées

Plateforme multi-agences de relecture, de correction et de validation des vidéos sous-titrées. Capt Production est la première agence cliente (et le jeu de données de démo).

> Copie du site Oncue installée dans le dépôt `c-sadi/project_barcelona` (dossier `web/`), branchée sur NOS services uniquement.

- **Code :** ce dossier (Next.js)
- **Base de données et fichiers :** notre projet Supabase (migrations dans `../supabase/migrations`)
- **Hébergement :** notre projet Vercel (Root Directory = `web`)
- **Robot de sous-titrage :** moteur Python du même dépôt (`../oncue`), lancé sur GitHub Actions par la route `/api/moteur`

---

## 1. Technologies

| Élément | Version / détail |
| --- | --- |
| Framework | Next.js 15 (App Router), React 19, TypeScript 5 |
| Style | Tailwind CSS 3, police Montserrat (Google Fonts via `next/font`) |
| Icônes | lucide-react |
| Données | `@supabase/supabase-js` 2.119.0 (base Postgres, Auth, Storage, Realtime) |
| Node | 20 ou plus récent (testé avec Node 22) |

## 2. Démarrer en local

```bash
npm install
npm run dev
```

Puis ouvrir http://localhost:3000 : toutes les pages demandent une connexion (page `/login`).
La connexion se fait uniquement par e-mail et mot de passe : il n'y a plus de boutons de démo.

Vérifications avant un commit : `npm run lint` et `npx tsc --noEmit` (le build complet se fait sur Vercel).

- Le site local utilise **la vraie base en ligne** : ce que vous faites en local (import, commentaire, suppression) apparaît aussi sur le site.
- Pour travailler sur une autre base, copiez `.env.example` en `.env.local` et remplacez les deux valeurs.
- La police est téléchargée depuis Google au moment du build : il faut une connexion internet pour `npm run build`.

## 3. Mettre en ligne (Vercel)

Le code est sur GitHub (dépôt `c-sadi/project_barcelona`, dossier `web/`), relié à notre projet Vercel.

- **Mise en ligne automatique** : chaque envoi (`git push`) sur la branche `main` met le site en production.
- Un envoi sur une autre branche crée une version de prévisualisation, sans toucher au site en ligne.

Mise en ligne manuelle, toujours possible (après `npx vercel link` vers notre projet) :

```bash
npx vercel deploy --prod
```

- Variables Vercel : voir `.env.example` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, et côté serveur `SUPABASE_SERVICE_KEY`, `GITHUB_TOKEN`).
- `npx vercel deploy` (sans `--prod`) crée une version de prévisualisation, protégée par la connexion Vercel.
- Variable optionnelle `GROQ_API_KEY` (type « Secret ») : transcription des commentaires dictés dans les navigateurs sans reconnaissance vocale (Firefox…). Sans elle, la dictée fonctionne dans Chrome, Edge et Safari.
- Pour revenir à une version précédente : tableau de bord Vercel › Deployments › « Promote to Production ».

## 4. Supabase

| Élément | Valeur |
| --- | --- |
| Projet | notre projet Supabase (voir `NEXT_PUBLIC_SUPABASE_URL`) |
| Forfait | Gratuit (50 Mo max par fichier) |
| Clé utilisée par le site | clé « publishable » (publique par nature), dans `lib/supabaseConfig.ts` (lue dans les variables d'environnement) |

Ne mettez jamais la clé `service_role` / secrète dans ce code : tout ce qui est dans `lib/` part dans le navigateur.

### Fichiers SQL (dossier `supabase/`)

- `migrations/0000_existant_acces_ouvert.sql` : structure complète de la base (tables, règles d'accès RLS, stockage, temps réel, statuts, approbation unique). À rejouer dans l'éditeur SQL pour recréer la base de zéro.
- `migrations/0003_commentaires_resolus.sql` : un client ne peut pas non plus créer un commentaire déjà « résolu ». Appliquée sur la base en ligne.
- `migrations/0002_styles.sql` : plusieurs styles par workspace, historique des versions, demandes de re-rendu (voir `docs/styles.md`). Appliquée sur la base en ligne.
- `migrations/0000b_existant_style_et_commentaires.sql` : style de sous-titres par client et passage automatique en « Modifications requises » quand une personne commente. Déjà appliqué sur la base en ligne.
- `migrations/0001_organisations_roles.sql` : organisations, rôles (oncue, founder, monteur, client), affectations des monteurs et **règles d'accès RLS** qui remplacent l'accès libre. Déjà appliqué sur la base en ligne. Idempotent.
- `seed/demo_data.sql` : rôles des 4 comptes de démo et 20 vidéos d'exemple (`is_demo`). Idempotent.
- `tests/rls_test.sql` : 20 tests des droits avec les comptes de démo (rien n'est modifié).

Les migrations se lancent **dans l'ordre** (0000, 0000b, 0001), puis `scripts/seed-demo.ts` (comptes), puis `seed/demo_data.sql`.

### Tables

| Table | Rôle |
| --- | --- |
| `profiles` | Un compte = un profil (prénom affiché sur ses commentaires) |
| `organizations` | Les agences (ex. Capt Production) |
| `memberships` | Le rôle de chaque compte (oncue, founder, monteur, client) et son organisation ou son workspace |
| `workspace_assignments` | Les workspaces assignés à chaque monteur |
| `brands` | Les workspaces clients (ex. Forvis Mazars), rattachés à une organisation. `style` et `style_sync` servent au robot de sous-titrage |
| `videos` | Une vidéo : titre, marque, campagne, `status`, `regen_state` |
| `video_versions` | Les versions d'une vidéo (V1, V2…) : fichier, miniature, `subtitle_state` |
| `comments` | Commentaires et réponses, liés à une version et à un timecode (et éventuellement un point sur l'image) |
| `approvals` | L'approbation d'une version (une seule par version) |

### Stockage (buckets privés, liens signés)

- `videos` : fichiers vidéo (mp4, mov, webm, m4v), 50 Mo max.
- `thumbnails` : miniatures (jpg, png, webp), 5 Mo max.

### Champs utilisés par le robot de sous-titrage

| Champ | Valeurs | Effet sur le site |
| --- | --- | --- |
| `video_versions.subtitle_state` | `pending` → `taken` → `done` | Tant que la dernière version est `pending` ou `taken`, le tag affiche « En cours » |
| `videos.regen_state` | `pending` → `taken` → `done` | Demandé par le bouton « Régénérer » ; « En cours » pendant le traitement |
| `rerender_requests.state` | `pending` → `taken` → `done`/`failed` (ou `cancelled`) | Re-rendu avec un nouveau style, traité par le moteur (bouton « Relancer ») |
| `brands.style_sync` | `pending` → `done` | Style de sous-titres d'un nouveau client à recopier par le moteur |

## 5. Fonctionnement

### Accès
Connexion par e-mail et mot de passe (Supabase Auth, `@supabase/ssr`, `middleware.ts`). Quatre rôles : **oncue**, **founder**, **monteur**, **client**. La matrice complète est dans [`docs/roles.md`](docs/roles.md). Les droits sont appliqués **dans la base** (RLS) et l'interface masque ce que le rôle ne permet pas.

En-tête : choix du workspace (selon les droits), rôle affiché dans le menu du profil, déconnexion.

### Statuts d'une vidéo

| Valeur en base | Tag affiché |
| --- | --- |
| `requires_validation` | Requiert validation |
| `needs_review` | À sous-titrer |
| `changes` | Modifications requises |
| `approved` | Approuvé |
| `failed` | Échec du rendu |
| *(traitement en cours)* | En cours — affichage seulement, la base garde le statut ci-dessus |

### Règles
- **Approbation :** une seule par vidéo, quel que soit le nombre de personnes qui ont commenté. Oncue, founder et monteur peuvent l'annuler (pas le client). Impossible d'approuver tant qu'il reste des commentaires non résolus.
- **Régénérer :** le bouton demande au robot d'appliquer les commentaires non résolus (`regen_state = pending`).
- **Versions :** toutes les versions sont conservées, même après approbation. On les supprime à la main dans le panneau « Versions » du lecteur (icône corbeille). Supprimer une version efface son fichier, sa miniature et ses commentaires. On ne peut pas supprimer la seule version d'une vidéo, ni la version approuvée (annuler l'approbation d'abord).
- **Téléchargement :** bouton « Télécharger » dans le lecteur (version affichée) et sur les vignettes (dernière version).
- **Temps réel :** les changements des autres apparaissent en quelques secondes, sans recharger (Supabase Realtime + rafraîchissement toutes les 20 s).
- **Responsive :** téléphone, tablette et ordinateur.

## 6. Organisation du code

| Chemin | Contenu |
| --- | --- |
| `app/layout.tsx` | Structure générale, police, fournisseurs |
| `app/(main)/page.tsx` | Tableau de bord |
| `app/(main)/workspaces/page.tsx` | Workspaces : workspaces clients › projets › vidéos, grille/liste, sélection multiple, suppression d’un client (founder) |
| `app/(main)/reviews/page.tsx` | Suivi des révisions |
| `app/(main)/team/page.tsx` | Prénom ; pour oncue et founder : membres et affectation des monteurs |
| `app/login/page.tsx` | Connexion par e-mail et mot de passe (ou création du compte après une invitation) |
| `middleware.ts` | Redirige vers `/login` sans session |
| `lib/permissions.ts` | Matrice des droits côté interface |
| `scripts/seed-demo.ts` | Crée les 4 comptes de démo (mots de passe lus dans l'environnement) |
| `docs/roles.md` | Rôles et droits |
| `components/styles/StyleEditor.tsx` | Éditeur du style de sous-titres (réglages façon Submagic, aperçu, versions), ouvert depuis l'import |
| `lib/brandStyle.ts` | Lecture et enregistrement du style d'un client (table `styles` + `brands.style` pour le robot) |
| `components/OncueDashboard.tsx` | Tableau de bord de l'équipe Oncue : les agences et l'accès à leur espace |
| `components/review/DictationButton.tsx` | Dictée des commentaires : reconnaissance vocale du navigateur (fr-FR), sinon enregistrement transcrit par `/api/transcribe` |
| `app/api/transcribe/route.ts` | Transcription d'un commentaire dicté (Groq Whisper, clé `GROQ_API_KEY` côté serveur, connexion requise) |
| `components/styles/StyleSettings.tsx` | Réglages de l'éditeur de styles, mêmes paramètres que Submagic |
| `lib/styleV2.ts` | Schéma Zod du style, conversion vers le format du robot |
| `docs/styles.md` | Styles : stockage, réglages « bientôt », synchronisation |
| `app/review/[id]/page.tsx` | Lecteur vidéo d'une vidéo |
| `components/review/` | Lecteur : écran principal, timeline, commentaires, panneaux (infos, versions, activité), partage |
| `components/UploadModal.tsx` | Import d'une vidéo ou d'une nouvelle version, création d'un client avec son style |
| `components/AssetCard.tsx` | Vignettes, lignes de tableau, boutons Télécharger / Supprimer |
| `components/StatusBadge.tsx` | Tag de statut (et « En cours ») |
| `lib/store.tsx` | Chargement des données, temps réel et toutes les actions |
| `lib/supabase.ts` | Connexion Supabase |
| `lib/media.ts` | Analyse des vidéos, miniatures, envoi des fichiers |
| `lib/captionStyle.ts` | Style de sous-titres d'un client (format attendu par le robot) |
| `lib/data.ts` | Libellés et couleurs des statuts |
| `lib/types.ts` | Types TypeScript |
| `supabase/` | Scripts SQL de la base |

## 7. Limites connues

- 50 Mo maximum par vidéo (forfait gratuit Supabase ; passer au forfait Pro pour plus).
- Pas encore d'écran d'invitation : les comptes et les rôles se créent avec `scripts/seed-demo.ts` / l'éditeur SQL (table `memberships`).
- Les connexions anonymes sont encore activées dans Supabase (Authentication › Sign In / Providers) : elles ne donnent accès à rien, mais il vaut mieux les désactiver.
- Les vidéos de démo réutilisent les fichiers de vraies vidéos ; dans les workspaces sans vidéo réelle, elles affichent le fichier d'un autre client (visible seulement par Oncue, le founder et les monteurs).
- Les suppressions (vidéo, version) sont définitives.
