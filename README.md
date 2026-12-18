# project_barcelona — Oncue

**Oncue** est une plateforme de révision vidéo avec un robot de sous-titrage automatique.
On importe une vidéo, le robot la sous-titre. L'équipe commente, le robot corrige, puis la vidéo est validée et publiée.

## Comment ça marche

```
Site Oncue (Vercel) ──import / Régénérer / style──▶ GitHub Actions « Oncue » (python -m oncue)
        ▲                                                   │
        │   versions sous-titrées, notifications, e-mails   │  transcription, agents IA, rendu vidéo
        └──────────────── Supabase (base + fichiers) ◀──────┘
```

1. L'utilisateur importe une vidéo sur le site.
2. Supabase prévient le moteur, qui se lance sur GitHub Actions.
3. Le moteur transcrit la vidéo, écrit les sous-titres avec l'IA, les incruste dans la vidéo, puis vérifie le résultat.
4. La nouvelle version apparaît sur le site. Les commentaires des relecteurs déclenchent une nouvelle version corrigée.

## Stack technique

| Partie | Technologie |
|---|---|
| Site | Next.js 15, React 19, Tailwind CSS, hébergé sur **Vercel** |
| Base de données, connexion, fichiers | **Supabase** (PostgreSQL, sécurité par rôle, stockage des vidéos, pg_cron) |
| Moteur / robot | **Python**, lancé par **GitHub Actions** (à la demande du site et toutes les heures) |
| Vidéo | **FFmpeg** (incrustation des sous-titres, captures d'écran) |
| IA | **Groq** (transcription et agents), Mistral possible en option |
| Tests | `pytest` (moteur) et PostgreSQL local (migrations) |

## Modèles IA

| Modèle | Usage | Résultat |
|---|---|---|
| Groq `whisper-large-v3` | Transcription de l'audio, mot par mot | ✅ Utilisé |
| Groq `openai/gpt-oss-120b` | Agents : sous-titrage, contrôle qualité, prise en compte des commentaires | ✅ Utilisé (gratuit, rapide) |
| Mistral `mistral-medium-latest` | Mêmes agents | ⚙️ Compatible, mais nécessite un compte Mistral payant |
| Google Gemini | Mêmes agents | ❌ Écarté : interdit en B2B, car les données peuvent servir à entraîner les modèles |

Le choix se fait avec la variable `IA_FOURNISSEUR` (`groq` ou `mistral`). Sans clé Mistral, Groq est utilisé.

## Organisation du dépôt

| Dossier | Rôle |
|---|---|
| `web/` | Le site : connexion, rôles (Oncue, Admin agence, Monteur, Client), vidéos, révision, style, publication sur les réseaux. |
| `supabase/migrations/` | Le schéma de la base et les règles de sécurité. |
| `oncue/` | Le moteur Python (agents IA, suivi des vidéos, e-mails). |
| `scripts/` | Transcription, rendu FFmpeg, vérification des clés. |
| `.github/workflows/` | Le lancement automatique du moteur. |
| `styles/`, `fonts/` | Les styles de sous-titres et les polices. |
| `tests/` | Les tests. |

## Lancer en local

Créer un fichier `.env` à la racine avec ses clés (il n'est jamais envoyé sur GitHub), puis :

```bash
python3 -m pip install -r requirements.txt
python3 -m pytest -q tests
python3 scripts/verifier_cles.py      # vérifie chaque clé (OK / ÉCHEC), sans les afficher
python3 -m oncue tour                 # nécessite ffmpeg
```

Pour voir où une vidéo bloque : `python3 -m oncue suivi --video ID`.

## Clés à configurer (jamais dans le code)

- **GitHub** (Settings → Secrets and variables → Actions)
  - Secrets : `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GROQ_API_KEY`, et `SMTP_USER` / `SMTP_PASSWORD` pour les e-mails.
  - Variables (facultatives) : `IA_FOURNISSEUR`, `ONCUE_SITE_URL`, `ONCUE_EMAIL_EQUIPE`.
- **Vercel** (Settings → Environment Variables) : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_SERVICE_KEY`, `GITHUB_TOKEN`.
