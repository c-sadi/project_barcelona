# Rôles et droits — Oncue.

## Modèle

**Organisation** (agence, ex. Capt Production) → **workspaces clients** (ex. Forvis Mazars, Crit : ce sont les lignes de la table `brands`) → **vidéos** (versions, commentaires, validations).

| Rôle | Périmètre |
|---|---|
| `oncue` | Toutes les organisations, tous les workspaces |
| `founder` | Tous les workspaces de **son** organisation |
| `monteur` | Seulement les workspaces qui lui sont **assignés** (table `workspace_assignments`) |
| `client` | Uniquement **son** workspace (`memberships.brand_id`) |

Un compte sans rôle (par exemple une ancienne session anonyme) ne voit **rien**.

**Accueil de l'équipe Oncue :** un tableau de bord des agences (nombre de clients, founders, monteurs, accès client) avec un bouton « Ouvrir l’espace » qui sélectionne l’agence (Workspaces). Le menu en haut à gauche permet de changer d’agence. Pas de liste des vidéos ni d'onglet « Révisions » sur le travail en cours des équipes.

## Matrice rôle × action

| Action | oncue | founder | monteur | client |
|---|:-:|:-:|:-:|:-:|
| Voir les vidéos de son périmètre | ✅ | ✅ | ✅ | ✅ |
| Télécharger une vidéo | ✅ | ✅ | ✅ | ✅ |
| Commenter, répondre (au clavier ou en dictée) | ✅ | ✅ | ✅ | ✅ |
| Modifier / supprimer **ses** commentaires | ✅ | ✅ | ✅ | ✅ |
| Supprimer le commentaire d'un autre | ✅ | ✅ | ✅ | ❌ |
| Marquer un commentaire « résolu » | ✅ | ✅ | ✅ | ❌ |
| Importer une vidéo ou une version | ✅ | ✅ | ✅ | ❌ |
| Changer le statut | ✅ | ✅ | ✅ | ❌ |
| Valider (approuver) / annuler | ✅ | ✅ | ✅ | ❌ |
| Régénérer (relancer le rendu) | ✅ | ✅ | ✅ | ❌ |
| Supprimer une vidéo / une version | ✅ | ✅ | ✅ | ❌ |
| Créer et modifier le style de sous-titres d'un client (depuis l'import) | ✅ | ✅ | ✅ | ❌ |
| Créer un workspace client | ✅ | ✅ (son organisation) | ❌ | ❌ |
| Assigner les monteurs aux workspaces | ✅ | ✅ (son organisation) | ❌ | ❌ |
| Voir la liste des membres | ✅ (tous) | ✅ (son organisation) | ❌ | ❌ |
| Attribuer un rôle à un compte | ✅ | ❌ (pour l'instant) | ❌ | ❌ |

## Où c'est appliqué

1. **Dans la base (la vraie protection)** — règles RLS de `supabase/migrations/0001_organisations_roles.sql`, table par table, stockage des fichiers compris. Un appel direct à l'API avec le jeton d'un client ne renvoie que son workspace.
2. **Dans l'interface** — `lib/permissions.ts` masque ce qu'un rôle ne peut pas faire, et `lib/store.tsx` refuse l'action avant même l'appel à la base.
3. **Pages** — `middleware.ts` renvoie vers `/login` sans session.

n8n et le robot de sous-titrage passent par un accès administrateur (service role) : ils ne sont pas soumis à ces règles.

## Vérifier

`supabase/tests/rls_test.sql` (éditeur SQL de Supabase) : 20 tests avec les 4 comptes de démo. Le script se termine volontairement par une erreur qui annule tous les essais ; le message doit être « RLS OK : 20 tests réussis ».

## Comptes de démo

| E-mail | Rôle | Périmètre |
|---|---|---|
| demo-oncue@oncue.test | oncue | tout |
| demo-founder@oncue.test | founder (Lorenzo) | Capt Production (10 workspaces) |
| demo-monteur@oncue.test | monteur | Forvis Mazars, Crit, HETIC |
| demo-client@oncue.test | client | Forvis Mazars |

Ces comptes servent aux données d'exemple. Il n'y a plus de boutons de démo sur la page de connexion : chacun se connecte avec son e-mail et son mot de passe.

## Accès sans boîte mail (migration 0009)

L'équipe Oncue peut créer une invitation « sans e-mail » (`invitations.sans_email = true`) pour un identifiant qui n'a pas de vraie boîte mail. La personne ouvre la page de connexion, clique « Vous avez reçu une invitation ? Créer mon compte » et choisit son mot de passe. Le compte est créé tout de suite, sans e-mail de confirmation, et ne reçoit jamais d'alerte par e-mail : l'alerte part alors à l'adresse de secours du moteur (ONCUE_EMAIL_SECOURS).

| Identifiant | Rôle | Périmètre |
|---|---|---|
| test-founder@oncue.com | founder | Capt Production |
| test-monteur@oncue.com | monteur | Forvis Mazars, Crit, HETIC |
| test-client@oncue.com | client | Forvis Mazars |

## Équipe, invitations et places (migration 0004)

- Le founder invite un membre depuis **Équipe** : e-mail, rôle (Founder = Admin, Monteur = Éditeur, Client = Invité) et workspaces clients.
- La personne crée son compte sur la page de connexion (« Vous avez reçu une invitation ? ») avec **la même adresse** : le déclencheur `private.accept_invitation` lui donne son rôle et ses accès.
- Places : founders + monteurs + invitations en attente, dans la limite de l'offre. Les clients (invités) ne prennent pas de place.
- Le founder peut retirer un membre (pas lui-même) et annuler une invitation en attente.
- Le founder (ou Oncue) peut supprimer un client : `public.delete_client` supprime ses vidéos, versions, commentaires, validations, styles et accès. Les fichiers vidéo restent dans le stockage, et la fiche du client chez le robot (`Clients`) n'est pas touchée.

## Dossiers projets (migration 0011)

Dans un workspace client, le bouton **Nouveau projet** crée un dossier (même vide) pour ranger les vidéos d'un même projet ou d'une campagne. Dans un dossier, **Renommer le dossier** change son nom, et ses vidéos suivent. Pour déplacer des vidéos, sélectionnez-les puis cliquez **Ranger dans**. À la racine, **Nouveau workspace client** crée un client.

- Créer, renommer et ranger : Oncue, les founders et les monteurs du workspace.
- Le client voit les dossiers de son workspace sans pouvoir les modifier.
- Une vidéo est rangée par `videos.campaign` (inchangé) ; la table `projects` garde les dossiers, même vides.
