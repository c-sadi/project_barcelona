"""CAPT - pipeline complet en Python (ticket PY-07) : remplace la partie « agents » du workflow n8n.

  vidéo → transcription (Groq Whisper, secours faster-whisper) → agent 1 génération → agent 2 relecture
        → rendu (scripts/process.py, inchangé) → agent 3 contrôle qualité → 1 reprise corrigée au plus
        → sorties dans <dossier_sortie> + apprentissage (corrections) + suivi (pipeline_runs, llm_calls)

Usage : python3 scripts/pipeline.py <video> <titre> [client] <dossier_sortie>
  (client facultatif : sans lui, la marque est reconnue d'après le titre)
Variables d'environnement :
  GROQ_API_KEY, GEMINI_API_KEY, MISTRAL_API_KEY   IA gratuites (au moins une)
  SUPABASE_URL, SUPABASE_KEY                        base (styles, glossaire, règles, suivi)
  JOB_ID, REVISION                                  suivi du job (facultatif)
  SUBS_PRECEDENTS, COMMENTAIRES                     pour une V2, V3… : sous-titres précédents (JSON) et commentaires
  LISIBILITE_MODE                                   auto | clair | sombre (sinon Clients.style.lisibilite.mode)
  MOTS_JSON                                         test : saute la transcription
Sorties : subtitled.mp4, subtitles.srt, subtitles.ass, subs_used.json, agents.json, report.json, capture_*.jpg
"""
import json
import os
import shutil
import sys
import time
import urllib.parse

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
sys.path.insert(0, os.path.dirname(ICI))

import process  # noqa: E402  (rendu existant, non modifié)
from agents import apprentissage, controle, generation, relecture, supabase_rest  # noqa: E402

MAX_TENTATIVES_RENDU = 2      # comme n8n : une seule reprise corrigée après le contrôle

MODES_LISIBILITE = {
    "auto": {},                # comportement actuel : texte noir ou blanc selon le contraste moyen, contour automatique
    "clair": {"texte_auto": False,
              "couleurs": {"texte": "#FFFFFF", "mot_cle_principal": "#FFFFFF", "mot_cle_secondaire": "#FFFFFF"}},
    "sombre": {"texte_auto": False, "_texte_noir": True,
               "couleurs": {"texte": "#000000", "mot_cle_principal": "#000000", "mot_cle_secondaire": "#000000",
                            "texte_inactif": "#4A4A4A"}},
}


class Suivi:
    """Ligne pipeline_runs : étape en cours et statut, visibles sur le site."""

    def __init__(self, job_id, revision, contexte):
        self.id = None
        self.job_id = job_id
        lignes = supabase_rest.inserer("pipeline_runs", {
            "job_id": job_id, "revision": revision, "workspace_id": contexte.get("workspace_id"),
            "client_id": contexte.get("client_id"), "etape": "demarrage", "statut": "en_cours",
            "regles_version": contexte.get("regles_version")}, retour=True)
        if isinstance(lignes, list) and lignes:
            self.id = lignes[0].get("id")

    def etape(self, nom, statut="en_cours", erreur=None, details=None):
        print(f"[{time.strftime('%H:%M:%S')}] {nom} : {statut}" + (f" ({erreur})" if erreur else ""))
        if self.id:
            valeurs = {"etape": nom, "statut": statut, "erreur": erreur}
            if details is not None:
                valeurs["details"] = details
            supabase_rest.modifier("pipeline_runs", f"id=eq.{self.id}", valeurs)


def contexte_client(titre, client_saisi):
    """Style (même logique que le rendu), ligne Clients (id, workspace, skill), glossaire et règles validées."""
    style, nom, menu_label, alias, alertes = process.resoudre_style(client_saisi, titre)
    ligne = {}
    if menu_label and supabase_rest.configure():
        filtre = "select=id,code,nom,skill_md,workspace_id&menu_label=eq." + urllib.parse.quote(menu_label)
        r = supabase_rest.lire("Clients", filtre)
        ligne = r[0] if r else {}
    regles = apprentissage.regles_actives(ligne.get("id"))
    return {
        "style": style, "client_nom": nom, "client_code": ligne.get("code") or client_saisi, "titre": titre,
        "client_id": ligne.get("id"), "workspace_id": ligne.get("workspace_id"), "skill_md": ligne.get("skill_md"),
        "glossaire": style.get("glossaire") or [], "regles": regles,
        "regles_version": ",".join(str(r["id"]) for r in regles) or None, "alertes": alertes,
    }


def transcrire(video, dossier):
    """Transcription mot par mot. Groq Whisper (gratuit) ; si indisponible, faster-whisper sur la machine."""
    try:
        process.phase_transcription(video, dossier)
    except Exception as e:
        try:
            from faster_whisper import WhisperModel   # secours local, sans quota
        except ImportError:
            raise RuntimeError(f"transcription Groq impossible ({e}) et faster-whisper non installé") from e
        audio = os.path.join(dossier, "audio.mp3")
        if not os.path.exists(audio):
            process.extract_audio(video, audio)
        modele = WhisperModel(os.environ.get("WHISPER_LOCAL", "small"), compute_type="int8")
        segments, info = modele.transcribe(audio, language="fr", word_timestamps=True)
        mots = [{"word": w.word.strip(), "start": round(w.start, 2), "end": round(w.end, 2)}
                for s in segments for w in (s.words or []) if w.word.strip()]
        if not mots:
            raise RuntimeError("transcription vide")
        json.dump(mots, open(os.path.join(dossier, "mots.json"), "w", encoding="utf-8"), ensure_ascii=False)
        json.dump({"statut": "ok", "duration": info.duration, "source": "faster-whisper"},
                  open(os.path.join(dossier, "report.json"), "w", encoding="utf-8"))
    mots = json.load(open(os.path.join(dossier, "mots.json"), encoding="utf-8"))
    duree = json.load(open(os.path.join(dossier, "report.json"), encoding="utf-8")).get("duration")
    return mots, duree


def ajustements_lisibilite(style):
    mode = (os.environ.get("LISIBILITE_MODE") or (style.get("lisibilite") or {}).get("mode") or "auto").strip().lower()
    return mode if mode in MODES_LISIBILITE else "auto", MODES_LISIBILITE.get(mode, {})


def rendre(video, titre, client_saisi, sortie, subs, ajustements):
    process.phase_rendu(video, titre, client_saisi, sortie, json.dumps(subs, ensure_ascii=False),
                        json.dumps(ajustements, ensure_ascii=False))
    return json.load(open(os.path.join(sortie, "report.json"), encoding="utf-8"))


def verifier_prerequis(video):
    """Messages clairs avant de commencer (plutôt qu'une erreur Windows « fichier introuvable »)."""
    problemes = []
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        problemes.append("FFmpeg introuvable : installez-le, puis fermez et rouvrez le terminal (et VS Code)")
    if not os.environ.get("MOTS_JSON") and not os.path.isfile(video):
        problemes.append(f"vidéo introuvable : {os.path.abspath(video)}")
    return problemes


def main(video, titre, client_saisi, sortie):
    os.makedirs(sortie, exist_ok=True)
    problemes = verifier_prerequis(video)
    if problemes:
        for p in problemes:
            print("ERREUR :", p)
        sys.exit(1)
    job_id = os.environ.get("JOB_ID") or None
    revision = int(os.environ.get("REVISION") or 0)
    precedents = json.loads(os.environ["SUBS_PRECEDENTS"]) if os.environ.get("SUBS_PRECEDENTS", "").strip() else None
    commentaires = os.environ.get("COMMENTAIRES", "")
    bilan = {"job_id": job_id, "revision": revision, "etapes": {}}

    suivi = None
    try:
        contexte = contexte_client(titre, client_saisi)
        suivi = Suivi(job_id, revision, contexte)
        journal = supabase_rest.journal_llm(job_id, contexte.get("workspace_id"))
        suivi.etape("transcription")
        dossier_t = os.path.join(sortie, "_transcription")
        mots, duree = transcrire(video, dossier_t)
        contexte["duree"] = duree
        bilan["etapes"]["transcription"] = {"mots": len(mots), "duree": duree}

        suivi.etape("agent_generation")
        gen = generation.generer(mots, contexte, precedents, commentaires, journal=journal)
        bilan["etapes"]["generation"] = {"sous_titres": len(gen["subs"]), "notes": gen["notes"],
                                         "glossaire_applique": gen["glossaire_applique"], "ia": gen["ia"]}

        suivi.etape("agent_relecture")
        subs, rapport_relecture = relecture.relire(gen["subs"], contexte, journal=journal)
        bilan["etapes"]["relecture"] = rapport_relecture

        mode, lisibilite = ajustements_lisibilite(contexte["style"])
        ajustements = process.fusion_profonde(gen["style"], lisibilite)
        bilan["lisibilite"] = mode

        for tentative in range(1, MAX_TENTATIVES_RENDU + 1):
            suivi.etape(f"rendu_{tentative}")
            rapport_rendu = rendre(video, titre, client_saisi, sortie, subs, ajustements)
            suivi.etape(f"agent_controle_{tentative}")
            qc = controle.controler(subs, contexte, sortie, "; ".join(rapport_rendu.get("alertes") or []), journal=journal)
            bilan["etapes"][f"controle_{tentative}"] = qc | {"subs": len(qc["subs"])}
            if qc["decision"] == "refaire" and tentative < MAX_TENTATIVES_RENDU:
                subs = qc["subs"]
                ajustements = process.fusion_profonde(ajustements, qc["style"])
                continue
            break
        bilan["decision"] = qc["decision"]

        if revision > 0 and precedents:
            suivi.etape("apprentissage")
            lignes = apprentissage.enregistrer_corrections(contexte, job_id, revision, precedents, subs, commentaires)
            bilan["etapes"]["apprentissage"] = {"corrections_enregistrees": len(lignes)}

        json.dump(subs, open(os.path.join(sortie, "subs_used.json"), "w", encoding="utf-8"), ensure_ascii=False)
        rapport_rendu.update(agents=True, decision_controle=qc["decision"], problemes_controle=qc["problemes"],
                             alertes=(contexte["alertes"] + (rapport_rendu.get("alertes") or []) + qc["alertes"]))
        json.dump(rapport_rendu, open(os.path.join(sortie, "report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        json.dump(bilan, open(os.path.join(sortie, "agents.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        shutil.copy(os.path.join(dossier_t, "mots.json"), os.path.join(sortie, "mots.json"))
        suivi.etape("termine", "termine", details={"decision": qc["decision"], "sous_titres": len(subs)})
        print(f"terminé : {len(subs)} sous-titres, contrôle {qc['decision']}, lisibilité {mode}")
    except Exception as e:
        raison = f"{type(e).__name__} : {e}"
        if suivi:
            suivi.etape("erreur", "erreur", raison[:500])
        json.dump({"statut": "erreur", "raison": raison, "bilan": bilan},
                  open(os.path.join(sortie, "report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("ERREUR :", raison)
        sys.exit(1)


if __name__ == "__main__":
    args = sys.argv[1:]
    if len(args) == 3:                       # client omis (PowerShell supprime les arguments vides "")
        args = [args[0], args[1], "", args[2]]
    if len(args) != 4:
        sys.exit(__doc__)
    if args[2].strip() in ("-", ""):         # « - » = reconnaître la marque d'après le titre
        args[2] = ""
    main(*args)
