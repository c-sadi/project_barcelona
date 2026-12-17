# Offres Oncue

| | Créateur | Studio | Agence | Sur-mesure |
|---|---|---|---|---|
| Cible | Créateur de contenu | Petite agence (1 à 5 monteurs) | Grande agence (6 à 15 monteurs) | > 120 vidéos, groupe, marque blanche |
| Places (founders + monteurs) | 1 | 5 | 15 | selon contrat |
| Vidéos en stock (hors archives) | 20 | 40 | 120 | selon contrat |
| Styles | 1 seul, modifiable 2 fois / mois | illimités (1 par client) | illimités (1 par client) | illimités |
| Invités (accès client) | non | illimités | illimités | illimités |
| Workspace séparé par client | non | oui | oui | oui |
| Nombre de clients | illimité | illimité | illimité | illimité |
| Rôles (admin / éditeur / invité) | non | oui | oui | oui |

Depuis la migration 0016 (17/12/2026), la limite porte sur le nombre de vidéos présentes en même temps dans l'agence, et plus sur le stockage en Go (migration 0015, abandonnée). Supprimer ou archiver une vidéo libère une place.

## Où sont appliquées les limites

Dans la base (migrations `0004_offres_quotas_invitations.sql` et `0005_sans_limite_de_clients.sql` : le nombre de clients n'est pas limité), donc impossibles à contourner depuis le navigateur :

- `organizations.plan` (+ `quota_videos` et `quota_places` pour le sur-mesure) ; `private.org_limits(o)` donne les limites.
- Vidéos : `private.org_videos_used(o)` compte les vidéos de l'agence hors démo et hors archives. Déclencheurs `videos_guard_quota` (nouvelle vidéo) et `videos_guard_unarchive` (vidéo sortie des archives) : refus quand le quota est atteint. Une nouvelle version ne compte pas. Le robot et n8n ne sont jamais bloqués. Les colonnes de stockage de 0015 restent en base mais ne bloquent plus rien.
- Places : `private.guard_seats`, appelé à la création d'une invitation et d'un membre. Le calcul (`private.seats_used`, migration 0010) compte le founder et les monteurs de l'agence, comptes et invitations en attente. L'équipe Oncue, les clients et les anciens comptes de test (adresse en `.test`) ne comptent pas.
- Créateur : 2 modifications de style par mois (`brands_guard_style_edit`, historique dans `style_edits`), pas d'invité client.
- `public.org_usage(o)` renvoie l'utilisation (vidéos en stock, places, modifications de style), affichée dans le tableau de bord et la page Équipe.

Dans l'interface : barre « Offre » (tableau de bord, Équipe), import bloqué avec message quand le quota de vidéos est atteint, compteur de modifications de style restantes (Créateur), rôles indisponibles grisés dans le formulaire d'invitation.

Changer l'offre d'une agence : tableau de bord Oncue, carte de l'agence.

## Archives

Un founder ou un monteur (et Oncue) peut archiver une vidéo pas encore validée, par exemple quand le client tarde à répondre : sélection dans Workspaces puis « Archiver », ou bouton « Archiver » de la page de relecture. La vidéo passe dans le dossier « Archives » du workspace et ne compte plus dans l'offre.

- On peut toujours la regarder et la commenter.
- La régénération est refusée (bouton masqué, et refus en base par le déclencheur `videos_guard_archive`).
- Pour la régénérer : « Remettre dans le workspace » (ou « Ranger dans » un dossier). Elle retrouve son dossier d'origine et recompte dans l'offre (refusé si le quota est atteint).
- Une vidéo validée ne peut pas être archivée. Les vidéos archivées n'apparaissent pas dans le tableau de bord ni dans Révisions.

# Audit : un style modifié est-il appliqué aux vidéos ?

**Réponse : oui, tout de suite, depuis le 16/12/2026.**

- À l'enregistrement d'un style, la base (déclencheur `brands_style_saved`, migration 0006) appelle le workflow n8n « Oncue – Appliquer le style tout de suite ».
- Il recopie le style dans `Clients.style` du robot (en quelques secondes) : toutes les vidéos importées ensuite l'utilisent.
- Il relance aussi le rendu des vidéos déjà importées du client avec le nouveau style, **sauf** : approuvées, en échec, en cours de sous-titrage ou de régénération, avec des commentaires non résolus (pour ne pas les marquer résolus sans les traiter). Une nouvelle version apparaît, statut « Requiert validation ».
- « Oncue – Synchro des styles » (toutes les 2 minutes) reste en filet de sécurité.

Ci-dessous, l'analyse d'origine.

Chemin actuel :

1. Le site enregistre le style dans `brands.style` et met `style_sync = update_pending` (ou `pending` pour un nouveau client).
2. Le robot ne lit **jamais** `brands.style` : au rendu, le workflow n8n « Devpost-Workflow » lit le style dans la table `Clients` de la base du robot (nœud « Lire le client » → « Préparer la tâche » → entrée `style` de « Lancer le rendu »).
3. Pour un **nouveau** client (`pending`), le workflow principal recopie le style dans `Clients` (nœuds « Style à copier ? » → « Créer le client (plateforme) » → « Marquer le style copié »). Ça marche.
4. Pour un client **existant** (`update_pending`), seul le workflow « Oncue – Synchro des styles » recopie le style dans `Clients.style`. Or il est **désactivé**.

Où ça bloque :

- **Blocage 1 :** le workflow de synchro des styles n'est pas activé. Les styles modifiés restent en `update_pending` (aujourd'hui : Crit et Forvis Mazars).
- **Blocage 2 :** la base du robot « Capt-Production » est en pause. Tant qu'elle l'est, ni la lecture des clients ni la recopie ne fonctionnent, donc aucune vidéo n'est traitée.
- Les vidéos déjà rendues gardent leur ancien style : il faut les régénérer (bouton Régénérer) après la synchronisation.

Correctif proposé (ne modifie pas les données de prod sans accord) :

1. Relancer la base du robot.
2. Activer « Oncue – Synchro des styles » : il recopie chaque `update_pending` dans `Clients.style` puis passe `style_sync = done`.
3. Option plus robuste, à valider car elle touche le workflow de production : dans « Préparer la tâche », fusionner `brands.style.style` par-dessus `Clients.style`, pour que le dernier style enregistré sur le site serve toujours, même si la synchro a du retard.

En attendant, l'import affiche « Nouveau style enregistré, en attente de transmission au robot » quand le style d'un client est en `update_pending`.
