# project_barcelona — Oncue

Plateforme de révision vidéo **Oncue** et robot de sous-titrage automatique. Tout tourne sur nos comptes :
Supabase `gzjhgraaonrutvbgjjbc`, GitHub Actions de ce dépôt, Vercel. **Pas de n8n** : ses 4 workflows sont
réécrits en Python dans `oncue/`, avec le même comportement.

```
Site Oncue (web/, Vercel) ──import / Régénérer / Relancer / style──▶ API GitHub (workflow_dispatch)
        ▲                                                                  │
        │ versions sous-titrées, notifications, e-mails                    ▼
Supabase (supabase/migrations) ◀──────────── GitHub Actions « Oncue » : python -m oncue
                                               ├─ agents Mistral (sous-titrage, contrôle qualité, retours)
                                               └─ scripts/process.py + render.py (Groq Whisper + gpt-oss-120b, FFmpeg)
```

| Dossier / fichier | Rôle |
|---|---|
| `web/` | Site Next.js : connexion, rôles (Oncue, Admin agence, Monteur, Client final), vidéos, révision, style, cloche, Agents IA. |
| `supabase/migrations/` | Schéma, sécurité par rôle (RLS), tables du robot (`Clients`, `Jobs`, `Animations`, `agent_lecons`), alertes. |
| `oncue/` | Le moteur Python qui remplace n8n (voir le tableau ci-dessous). |
| `.github/workflows/oncue.yml` | Lance le moteur : à la demande du site et toutes les heures (rattrapage). |
| `.github/workflows/subtitles.yml` | Le robot seul, lancé à la main (test d'une vidéo). |
| `scripts/process.py`, `scripts/render.py` | Transcription (Groq `whisper-large-v3`), correction (`openai/gpt-oss-120b`), rendu FFmpeg, captures. |
| `styles/`, `fonts/`, `clients.json` | Styles de départ et polices (Supabase `Clients.style` reste la source de vérité). |
| `tests/` | Tests du moteur (`pytest`) et des migrations (`tests/sql/rejouer.sh`). |

## Correspondance n8n → Python

| Workflow n8n d'origine | Python |
|---|---|
| Devpost-Workflow : « Vérifier la plateforme » / « Événement plateforme » | `python -m oncue plateforme` → `Moteur.plateforme()` |
| … import → transcription → agent sous-titrage → rendu → contrôle qualité → nouvelle version | `Moteur.traiter_version()`, `rendre_et_controler()`, `publier()` |
| … commentaires → agent retours → réponses + re-rendu | `Moteur.traiter_retours()` |
| … attente 5 min / « Bloqué ? » | délai par phase (`ONCUE_DELAI_PHASE_MINUTES`, 5 par défaut) → `Moteur.delai()` |
| … e-mail « marque inconnue » avec formulaire | choix dans la cloche du site (`decider_marque`) + e-mail avec lien |
| … table de données n8n « leçons » | table Supabase `agent_lecons` |
| Oncue – Appliquer le style tout de suite | `python -m oncue style --brand ID [--video ID]` |
| Oncue – Synchro des styles (toutes les 2 min) | `python -m oncue synchro` (dans chaque passage `tour`) |
| Oncue – Alertes d'échec | trigger SQL `signaler_echec` + `destinataires_alerte` + `courriels.alertes_echec` |

Modèles, prompts système, schémas de sortie et réglages repris à l'identique (`oncue/prompts/`) ;
`tests/test_parite_n8n.py` exécute le code JavaScript d'origine avec Node et vérifie que le Python donne le même
résultat (quand les exports d'origine sont présents en local dans `n8n/origine/`, ignoré par git).

## Lancer en local

```bash
cp .env.example .env      # puis remplir les clés (le fichier .env n'est jamais commité)
python3 -m pip install -r requirements.txt
python3 -m pytest -q tests
python3 scripts/verifier_cles.py      # chaque clé : OK / ÉCHEC (aucune clé affichée)
python3 -m oncue tour                 # nécessite ffmpeg
```

### Où ça bloque ?

- Chaque passage du moteur écrit une ligne horodatée par étape (terminal local et journal GitHub Actions) :
  `[10:33:46] vidéo ab92377b · agent sous-titrage (Mistral …) · ÉCHEC en 1 s · …`
- `python3 -m oncue suivi` (ou `--video ab92377b`) : historique d'une vidéo lu dans la base — versions, jobs du
  robot, commentaires, erreurs — et un diagnostic. Lecture seule.
- Pour que ce soit votre ordinateur (et non GitHub Actions) qui traite une vidéo : désactivez le workflow
  « Oncue » (Actions → Oncue → … → Disable workflow), puis lancez `python3 -m oncue plateforme`.
  Réactivez-le ensuite (Enable workflow).

## Secrets et variables GitHub Actions (Settings → Secrets and variables → Actions)

- Secrets : `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY` (si IA_FOURNISSEUR=mistral), `SMTP_USER`, `SMTP_PASSWORD`.
- Variables : `IA_FOURNISSEUR` (`groq` ou `mistral`), `IA_MODELE_SOUS_TITRAGE`, `IA_MODELE_CONTROLE`, `IA_MODELE_RETOURS`, `ONCUE_SITE_URL`, `ONCUE_EMAIL_EQUIPE`, `ONCUE_EMAIL_SECOURS`, `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`,
  `ONCUE_DELAI_PHASE_MINUTES` (facultatives sauf les deux premières).

Le robot vient du dépôt public LalieWd/Capt-Production (branche `main`, récupéré en lecture seule,
remote `source-lalie`, envoi désactivé). Rien n'est jamais renvoyé vers ce dépôt ni vers leurs services.
