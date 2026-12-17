# project_barcelona — Oncue

Plateforme de révision vidéo **Oncue** et robot de sous-titrage automatique piloté par **n8n**.

```
Site Oncue (web/, Vercel)  ──import / régénérer / style──▶  n8n (n8n/oncue/)
        ▲                                                    │  agents Gemini (sous-titrage, contrôle qualité, retours)
        │ nouvelles versions, alertes                        ▼
Supabase (supabase/migrations)  ◀────────────  GitHub Actions « Sous-titres » (.github/workflows/subtitles.yml)
                                                 scripts/process.py + render.py (Groq Whisper + gpt-oss-120b, FFmpeg)
```

| Dossier / fichier | Rôle |
|---|---|
| `web/` | Site Next.js : connexion, rôles (Oncue, Admin agence, Monteur, Client final), vidéos, révision, style, cloche, Agents IA. |
| `supabase/migrations/` | Schéma, sécurité par rôle (RLS), tables du robot (`Clients`, `Jobs`, `Animations`). |
| `n8n/oncue/` | Nos copies des 4 workflows n8n (à importer dans **notre** n8n). Voir `n8n/oncue/README.md`. |
| `.github/workflows/subtitles.yml` | Le robot lancé par n8n (ne pas renommer : n8n l'appelle par son id). |
| `scripts/process.py`, `scripts/render.py` | Transcription (Groq `whisper-large-v3`), correction (`openai/gpt-oss-120b`), rendu FFmpeg, captures. |
| `scripts/pipeline.py`, `scripts/apprendre.py` | Notre ancien pipeline local (conservé). |
| `styles/`, `fonts/`, `clients.json` | Styles et polices de secours (Supabase `Clients.style` reste la source de vérité). |

## Phases du robot (pilotées par n8n)

- `transcription` : vidéo → `mots.json` (mot, début, fin).
- `render` : sous-titres validés par l'agent → vidéo incrustée, `.srt`, captures pour le contrôle qualité.

Secrets GitHub Actions requis : `GROQ_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`.

Le robot vient du dépôt public LalieWd/Capt-Production (branche `main`, récupéré en lecture seule,
remote `source-lalie`, envoi désactivé). Rien n'est jamais renvoyé vers ce dépôt ni vers leurs services.
