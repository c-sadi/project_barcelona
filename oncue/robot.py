"""Lance les phases du robot (scripts/process.py) dans le même passage GitHub Actions.

Remplace « Lancer le runner GitHub » / « Lancer le rendu » + le rappel de n8n : on obtient directement
l'équivalent du corps que le robot envoyait (status, phase, errors, subs, style, captures…).
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from .config import RACINE

SCRIPT = RACINE / "scripts" / "process.py"


class DelaiDepasse(RuntimeError):
    def __init__(self, phase, minutes):
        super().__init__(f"phase {phase} : plus de {minutes} minutes")
        self.phase, self.minutes = phase, minutes


def _lire(chemin, defaut=""):
    try:
        return Path(chemin).read_text(encoding="utf-8")
    except OSError:
        return defaut


def lancer(cfg, phase, video, dossier, titre, client_code, job_id, revision, tentative, subs="", style=""):
    """Exécute une phase. Renvoie le « retour du robot » :
    {status: success|error, phase, job_id, revision, attempt, title, client_code, run_url, errors,
     mots (transcription), subs, style, captures (rendu), mp4, srt}."""
    dossier = Path(dossier)
    dossier.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, PHASE=phase, SUBS=subs or "", SUPABASE_URL=cfg.supabase_url, SUPABASE_KEY=cfg.supabase_cle)
    cmd = [sys.executable, str(SCRIPT), str(video), titre or "", client_code or "", str(dossier), style or ""]
    retour = {"phase": phase, "job_id": job_id, "revision": str(revision), "attempt": str(tentative), "title": titre,
              "client_code": client_code, "run_url": cfg.url_lancement}
    try:
        p = subprocess.run(cmd, cwd=RACINE, env=env, capture_output=True, text=True, timeout=cfg.delai_phase_s)
    except subprocess.TimeoutExpired:
        raise DelaiDepasse(phase, round(cfg.delai_phase_s / 60)) from None
    sys.stdout.write(p.stdout[-4000:])
    rapport = {}
    try:
        rapport = json.loads(_lire(dossier / "report.json", "{}"))
    except ValueError:
        pass
    if p.returncode != 0:
        raison = rapport.get("raison") or (p.stderr or "")[-600:] or "erreur pendant le traitement"
        return {**retour, "status": "error", "errors": raison, "rapport": rapport}
    retour.update(status="success", rapport=rapport)
    if phase == "transcription":
        retour["mots"] = _lire(dossier / "mots.json")
    else:
        retour.update(subs=_lire(dossier / "subs_used.json"), style=_lire(dossier / "style_input.json"),
                      errors=_lire(dossier / "errors.txt"), mp4=str(dossier / "subtitled.mp4"),
                      srt=str(dossier / "subtitles.srt"),
                      captures=sorted(str(c) for c in dossier.glob("capture_*.jpg")))
    return retour
