# Lancer la plateforme Oncue. sur son ordinateur

Comptez environ 5 minutes. Aucune clé ni aucun compte n'est nécessaire.

## 1. Installer Node.js (une seule fois)

- Téléchargez la version **LTS** sur https://nodejs.org, puis installez-la (Mac ou Windows).
- Pour vérifier, ouvrez un terminal et tapez `node -v`. Le numéro affiché doit être **20 ou plus**.
- Pour ouvrir un terminal :
  - sur Mac, ouvrez l'application **Terminal** ;
  - sur Windows, ouvrez **PowerShell**.

## 2. Ouvrir le dossier dans le terminal

1. Récupérez le dépôt `c-sadi/project_barcelona`.
2. Dans le terminal, tapez `cd ` (avec un espace), glissez le dossier `web` du dépôt dans la fenêtre, puis appuyez sur Entrée.

## 3. Installer et démarrer

```bash
npm install
```

(La première fois seulement, compter 1 à 2 minutes.)

```bash
npm run dev
```

Quand `Ready` s'affiche, ouvrez **http://localhost:3000** dans le navigateur.

- Pour arrêter le site : `Ctrl + C` dans le terminal.
- Pour le relancer plus tard : `npm run dev` suffit.

## Important

- **Le site local est branché sur la vraie base en ligne.** Les vidéos, les commentaires et les approbations sont les mêmes que sur le site en ligne (copiez `.env.example` en `.env.local` et remplissez-le). Toute suppression faite en local est donc réelle.
- Pour travailler sur une base de test séparée :
  - copiez `.env.example` en `.env.local` ;
  - remplacez les deux valeurs ;
  - exécutez les scripts de `supabase/` sur cette nouvelle base.
- Il faut une connexion internet, pour la base et pour la police d'écriture.

## En cas de problème

| Message | Solution |
|---|---|
| `node` ou `npm` introuvable | Node.js n'est pas installé : reprenez l'étape 1, puis rouvrez le terminal. |
| `Port 3000 is in use` | Le site est déjà lancé ailleurs. Ouvrez l'adresse affichée (par exemple `localhost:3001`). |
| Erreur pendant `npm install` | Supprimez le dossier `node_modules` s'il existe, puis relancez `npm install`. |

Pour la documentation technique complète (structure du code, base de données, robot, mise en ligne sur Vercel), voir `README.md`.
