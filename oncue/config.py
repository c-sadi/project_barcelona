"""Réglages lus dans l'environnement (secrets GitHub Actions, ou .env en local). Aucune clé dans le code."""
import os
from dataclasses import dataclass
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent


def _env(nom, defaut=""):
    return (os.environ.get(nom) or defaut).strip()


@dataclass
class Config:
    supabase_url: str
    supabase_cle: str
    gemini_cle: str
    modele_sous_titrage: str
    modele_controle: str
    modele_retours: str
    site_url: str
    email_equipe: str
    email_secours: str
    smtp_hote: str
    smtp_port: int
    smtp_utilisateur: str
    smtp_mot_de_passe: str
    email_expediteur: str
    delai_phase_s: int
    url_lancement: str
    dossier_travail: Path

    @classmethod
    def depuis_env(cls):
        serveur, depot, run = _env("GITHUB_SERVER_URL", "https://github.com"), _env("GITHUB_REPOSITORY"), _env("GITHUB_RUN_ID")
        equipe = _env("ONCUE_EMAIL_EQUIPE")
        return cls(
            supabase_url=_env("SUPABASE_URL").rstrip("/"),
            supabase_cle=_env("SUPABASE_SERVICE_KEY") or _env("SUPABASE_KEY"),
            gemini_cle=_env("GEMINI_API_KEY") or _env("GOOGLE_API_KEY"),
            modele_sous_titrage=_env("GEMINI_MODELE_SOUS_TITRAGE", "models/gemini-3.5-flash"),
            modele_controle=_env("GEMINI_MODELE_CONTROLE", "models/gemini-3.5-flash"),
            modele_retours=_env("GEMINI_MODELE_RETOURS", "models/gemini-3.5-flash"),
            site_url=_env("ONCUE_SITE_URL").rstrip("/"),
            email_equipe=equipe,
            email_secours=_env("ONCUE_EMAIL_SECOURS", equipe),
            smtp_hote=_env("SMTP_HOST", "smtp.gmail.com"),
            smtp_port=int(_env("SMTP_PORT", "465")),
            smtp_utilisateur=_env("SMTP_USER"),
            smtp_mot_de_passe=_env("SMTP_PASSWORD"),
            email_expediteur=_env("EMAIL_FROM") or _env("SMTP_USER"),
            delai_phase_s=int(float(_env("ONCUE_DELAI_PHASE_MINUTES", "5")) * 60),
            url_lancement=f"{serveur}/{depot}/actions/runs/{run}" if depot and run else "",
            dossier_travail=Path(_env("ONCUE_DOSSIER_TRAVAIL", str(RACINE / "travail"))),
        )

    def verifier(self):
        manque = [n for n, v in (("SUPABASE_URL", self.supabase_url), ("SUPABASE_SERVICE_KEY", self.supabase_cle)) if not v]
        if manque:
            raise RuntimeError("Variables manquantes : " + ", ".join(manque))
