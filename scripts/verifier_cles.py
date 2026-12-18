"""Vérifie, une par une, les clés du fichier .env (à la racine du projet), sans jamais les afficher.

Usage, depuis la racine du projet, environnement virtuel activé :
    python scripts/verifier_cles.py

Chaque service reçoit un tout petit appel : lecture d'une marque (Supabase), liste des modèles (Groq),
une phrase en JSON (IA choisie : Mistral ou Groq), connexion sans envoi (Gmail). Rien n'est modifié dans la base.
"""
import json
import shutil
import smtplib
import ssl
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from oncue import ia  # noqa: E402
from oncue.__main__ import charger_env  # noqa: E402
from oncue.config import Config  # noqa: E402
from oncue.supa import Supabase  # noqa: E402

resultats = []


def verifier(nom, fonction):
    try:
        detail = fonction()
        resultats.append(True)
        print(f"  OK     {nom}" + (f" — {detail}" if detail else ""))
    except Exception as e:
        resultats.append(False)
        message = str(e).replace("\n", " ")[:300]
        print(f"  ÉCHEC  {nom} — {type(e).__name__} : {message}")


def supabase(cfg):
    if not (cfg.supabase_url and cfg.supabase_cle):
        raise RuntimeError("SUPABASE_URL ou SUPABASE_SERVICE_KEY vide dans .env")
    marques = Supabase(cfg.supabase_url, cfg.supabase_cle).requete("GET", "/rest/v1/brands",
                                                                   {"select": "id", "limit": "1"}, essais=1)
    return f"base joignable, {len(marques or [])} marque lue"


def groq():
    import os
    cle = os.environ.get("GROQ_API_KEY", "").strip()
    if not cle:
        raise RuntimeError("GROQ_API_KEY vide dans .env")
    req = urllib.request.Request("https://api.groq.com/openai/v1/models",
                                 headers={"Authorization": "Bearer " + cle, "User-Agent": "oncue-verif/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            modeles = [m.get("id") for m in json.loads(r.read()).get("data", [])]
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code} (401 = clé refusée)") from None
    if "whisper-large-v3" not in modeles:
        return "clé acceptée, mais whisper-large-v3 n'est pas dans la liste des modèles"
    return "clé acceptée, whisper-large-v3 disponible"


def ia_agents(cfg):
    schema = {"type": "object", "properties": {"message": {"type": "string"}}, "required": ["message"]}
    vus = []
    for modele in dict.fromkeys((cfg.modele_sous_titrage, cfg.modele_controle, cfg.modele_retours)):
        sortie = ia.generer(cfg.ia, modele, "Réponds uniquement en JSON.", "Dis bonjour en une phrase courte.",
                            schema, max_jetons=300, timeout=60)
        vus.append(f"{modele} : « {sortie['message'][:50]} »")
    return " ; ".join(vus)


def gmail(cfg):
    if not (cfg.smtp_utilisateur and cfg.smtp_mot_de_passe):
        raise RuntimeError("SMTP_USER ou SMTP_PASSWORD vide dans .env (seulement pour les e-mails d'alerte)")
    with smtplib.SMTP_SSL(cfg.smtp_hote, cfg.smtp_port, context=ssl.create_default_context(), timeout=30) as s:
        s.login(cfg.smtp_utilisateur, cfg.smtp_mot_de_passe)
    return "connexion acceptée (aucun e-mail envoyé)"


def ffmpeg():
    chemin = shutil.which("ffmpeg")
    if not chemin:
        raise RuntimeError("ffmpeg introuvable : nécessaire au rendu des vidéos sur cet ordinateur")
    return "installé"


def main():
    fichier = Path(__file__).resolve().parent.parent / ".env"
    if not fichier.exists():
        print(f"Fichier .env introuvable : {fichier}\nCopiez .env.example en .env et remplissez-le.")
        return 1
    charger_env(fichier)
    cfg = Config.depuis_env()
    print("Vérification des clés de .env :")
    verifier("Supabase (SUPABASE_SERVICE_KEY)", lambda: supabase(cfg))
    verifier("Groq, transcription (GROQ_API_KEY)", groq)
    verifier(f"{cfg.ia_nom}, agents IA (IA_FOURNISSEUR={cfg.ia_fournisseur}, {cfg.ia.infos['variable']})",
             lambda: ia_agents(cfg))
    verifier("Gmail, e-mails d'alerte (SMTP_USER / SMTP_PASSWORD)", lambda: gmail(cfg))
    verifier("ffmpeg, rendu vidéo en local", ffmpeg)
    print("Tout est prêt." if all(resultats) else "Corrigez les lignes en ÉCHEC dans .env, puis relancez.")
    return 0 if all(resultats) else 1


if __name__ == "__main__":
    sys.exit(main())
