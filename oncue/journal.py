"""Suivi pas à pas du moteur : une ligne horodatée par étape, visible dans le terminal local
et dans les journaux GitHub Actions. Aucune clé n'est jamais écrite ici.

Exemple : [10:33:46] vidéo ab92377b · sous-titrage (agent) · ÉCHEC · HTTP 402 …
"""
import time
from datetime import datetime


def _court(v):
    v = str(v or "")
    return v[:8] if len(v) == 36 and v.count("-") == 4 else v


def etape(video, quoi, detail="", etat=""):
    ligne = f"[{datetime.now():%H:%M:%S}] " + (f"vidéo {_court(video)} · " if video else "") + quoi
    if etat:
        ligne += f" · {etat}"
    if detail:
        ligne += f" · {str(detail)[:300]}"
    print(ligne, flush=True)


class Chrono:
    """with Chrono(video, "agent sous-titrage"): … → « début » puis « OK en 12 s » ou « ÉCHEC en 3 s · raison »."""

    def __init__(self, video, quoi, detail=""):
        self.video, self.quoi, self.detail = video, quoi, detail

    def __enter__(self):
        self.debut = time.monotonic()
        etape(self.video, self.quoi, self.detail, "début")
        return self

    def __exit__(self, type_, valeur, _tb):
        duree = f"{time.monotonic() - self.debut:.0f} s"
        if valeur is None:
            etape(self.video, self.quoi, "", f"OK en {duree}")
        else:
            etape(self.video, self.quoi, f"{type_.__name__} : {valeur}", f"ÉCHEC en {duree}")
        return False
