# Styles de sous-titres — Oncue.

Il n'y a pas d'onglet Styles : le style se crée et se modifie **dans la fenêtre d'import d'une vidéo**.

- **Client existant** : choisir sa tuile, puis le bouton réglages (icône curseurs) en bas à droite de la tuile. Réservé à oncue, founder et monteur. Le style enregistré s'applique aux prochaines vidéos du client.
- **Nouveau client** (oncue, founder) : « Nouveau client », son nom, puis « Personnaliser ». Le style est enregistré avec le client au moment de l'import.

L'éditeur reprend les réglages de Submagic, dans le même ordre : mots affichés ; police (famille, import de police, graisse, taille, casse) ; position verticale et horizontale ; couleurs (texte, mots-clés principale / deuxième / troisième, texte et fond mis en valeur) ; contour ; ombre (taille, couleur) ; emojis ; lignes (retour à la ligne, ponctuation, affichage pendant les silences) ; police secondaire ; texte mis en valeur (animation, couleurs, ombre) ; animations (bloc, mots, variantes). S'y ajoutent des modèles de départ (Sobre, Impact, Karaoké, Élégant), un aperçu 9:16 animé, « Réinitialiser » et « Versions » (restaurer une version précédente).

## Stockage

Depuis la migration `0002_styles.sql` :

| Table | Rôle |
|---|---|
| `styles` | Le style d'un workspace (ligne `is_default`, `data` = réglages de l'éditeur). La table permet plusieurs styles par client, mais l'interface n'utilise que le style par défaut. |
| `style_versions` | Historique : une ligne écrite **par la base** (déclencheur) à chaque création ou modification des réglages. « Restaurer » recharge une version dans l'éditeur ; il faut ensuite enregistrer. |
| `rerender_requests` | Demandes « Appliquer et re-rendre » : une vidéo + le style, état `pending` → `taken` → `done`/`failed`, ou `cancelled`. Une seule demande ouverte par vidéo. Jamais sur une vidéo de démo. |

Droits : lecture pour toute personne qui voit le workspace ; écriture réservée à oncue, founder et monteur assigné. Un client ne peut ni créer de style ni demander de re-rendu. Côté site, une demande ne peut qu'être annulée ; les autres états sont réservés au robot.

Le style **par défaut** est en plus recopié dans `brands.style` (c'est ce que lit n8n) à chaque enregistrement ou changement de style par défaut, avec `style_sync = update_pending`. Un workspace sans ligne dans `styles` affiche un « Style principal » repris de `brands.style`, créé au premier enregistrement.

`brands.style` (JSON) contient :

| Clé | Contenu | Lu par |
|---|---|---|
| `style` | Format du robot (même forme que `Clients.style`) | n8n → robot |
| `skill_md` | Consignes pour l'agent | n8n → robot |
| `editor` | Réglages de l'éditeur, validés par Zod, avec `version: 3` | le site |

Code : `lib/styleV2.ts` (schéma, lecture des anciens styles, conversion vers le format du robot), `lib/brandStyle.ts` (lecture et enregistrement), `components/styles/StyleEditor.tsx`, `StyleSettings.tsx`, `StylePreview.tsx`, ouverts depuis `components/UploadModal.tsx`.

La conversion **conserve toutes les clés existantes** du style robot et ne remplace que celles gérées par l'éditeur.

## Ce que le robot rend

Tous les réglages de l'éditeur sont rendus par le robot (`render.py` et `process.py`, branche `styles-oncue` du dépôt du robot) :
mots affichés, police (y compris une **police importée** : fichier .ttf/.otf envoyé dans le bucket public `fonts`, que le robot télécharge au rendu et dont il lit le vrai nom), graisse, taille, casse (phrase, majuscules, minuscules), position, couleurs (texte, 3 couleurs de mots-clés : si la troisième diffère de la deuxième, les trois alternent), contour, ombre, **emojis** (l'agent de sous-titrage ajoute un champ `emoji` sur environ 1 sous-titre sur 4 ; le robot incruste l'image Twemoji au-dessus du texte), retour à la ligne, ponctuation, **affichage pendant les silences** (le texte reste jusqu'au sous-titre suivant, pause de 4 s au plus), police secondaire, **texte mis en valeur** (boîte colorée derrière les mots-clés, animation pop / rebond / zoom), animations du bloc (fondu, glissement, pop) et des mots (fondu, pop, karaoké, rebond), **variantes** (un bloc sur trois change d'animation).

Clés envoyées au robot : `police.casse`, `police.url`, `couleurs.mot_cle_secondaire`, `mots_cles.couleurs_tournantes`, `mise_en_valeur {actif, couleur_texte, couleur_fond, ombre, animation}`, `animation.bloc`, `animation.variantes`, `contenu.emojis`, `contenu.afficher_silences`. Toutes sont facultatives : absentes, le rendu est inchangé.

## Modèles (migration 0012)

Les tuiles « Modèles » de l'éditeur viennent de la table `style_templates`. Bouton **Personnaliser** : enregistrer les réglages en cours dans un modèle, renommer, supprimer, ou « Nouveau modèle ».
- Modèles communs (`organization_id` vide) : créés et modifiés par Oncue, visibles par toutes les agences.
- Modèles d'agence : créés par ses founders et monteurs. Modifier un modèle commun depuis une agence crée la version de l'agence (même nom), qui le remplace pour elle ; la supprimer rétablit le modèle commun.
- Les clients ne voient pas les modèles.

## Synchronisation avec le robot

- `style_sync = pending` : client pas encore créé chez le robot. n8n le crée avec ce style (inchangé).
- `style_sync = update_pending` : style modifié d'un client **existant**. Le workflow principal l'ignore ; c'est le workflow séparé **« Oncue – Synchro des styles »** (n8n, toutes les 2 minutes) qui s'en charge :
  1. il retrouve le client du robot avec la même règle que le workflow principal (code, nom ou alias contenus dans le nom du workspace ; jamais `default`) ;
  2. il recopie dans `Clients.style` **uniquement** les réglages gérés par l'éditeur (police, taille, casse, police des mots-clés, couleurs, mots-clés, contour, ombre, animation, mise en page, ponctuation) et garde toutes les autres clés du robot ;
  3. il passe `style_sync` à `done`, ou à `introuvable` si aucun client ne correspond.
- Workspace sans style (client créé directement chez le robot) : le même workflow recopie le style actuel du robot dans `brands.style` (`style_sync = done`), pour que l'éditeur parte du vrai style.
- Ce workflow ne doit être activé que si la base du robot (projet Supabase « Capt-Production ») est active.

## Re-rendu avec un nouveau style

L'interface ne propose plus « Appliquer et re-rendre » (il n'y a plus d'onglet Styles). La table `rerender_requests` reste en place, vide, pour le jour où n8n saura refaire un rendu avec un nouveau style : son circuit de régénération actuel (`videos.regen_state`) réutilise le style du rendu précédent.
