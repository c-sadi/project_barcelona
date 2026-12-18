"""Réglages lus dans l'environnement (secrets GitHub Actions, ou .env en local). Aucune clé dans le code."""
import os
from dataclasses import dataclass
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
MODELE_MISTRAL = "mistral-medium-latest"
MODELE_GROQ = "openai/gpt-oss-120b"     # modèle « production » de Groq, sorties JSON structurées, sans images


def _env(nom, defaut=""):
    return (os.environ.get(nom) or defaut).strip()


@dataclass
class Config:
    supabase_url: str
    supabase_cle: str
    ia_fournisseur: str
    ia_cle: str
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
    ia_max_jetons: int = 0
    ia_images: bool = True      # le contrôle qualité reçoit 2 captures (le modèle doit savoir lire des images)

    @property
    def ia(self):
        from .ia import Acces
        return Acces(self.ia_fournisseur, self.ia_cle, self.ia_max_jetons)

    @property
    def ia_nom(self):
        from .ia import FOURNISSEURS
        return FOURNISSEURS[self.ia_fournisseur]["nom"]

    @classmethod
    def depuis_env(cls):
        serveur, depot, run = _env("GITHUB_SERVER_URL", "https://github.com"), _env("GITHUB_REPOSITORY"), _env("GITHUB_RUN_ID")
        equipe = _env("ONCUE_EMAIL_EQUIPE")
        # IA des 3 agents : « mistral » ou « groq » (Gemini est exclu). Sans réglage : Mistral s'il a une clé,
        # sinon Groq (même clé que la transcription).
        fournisseur = _env("IA_FOURNISSEUR", "mistral" if _env("MISTRAL_API_KEY") else "groq").lower()
        if fournisseur not in ("mistral", "groq"):
            raise RuntimeError(f"IA_FOURNISSEUR inconnu : {fournisseur} (choisir mistral ou groq)")
        groq = fournisseur == "groq"

        def modele(agent):
            return (_env(f"IA_MODELE_{agent}") or ("" if groq else _env(f"MISTRAL_MODELE_{agent}"))
                    or (MODELE_GROQ if groq else MODELE_MISTRAL))
        return cls(
            supabase_url=_env("SUPABASE_URL").rstrip("/"),
            supabase_cle=_env("SUPABASE_SERVICE_KEY") or _env("SUPABASE_KEY"),
            ia_fournisseur=fournisseur,
            ia_cle=_env("GROQ_API_KEY" if groq else "MISTRAL_API_KEY"),
            modele_sous_titrage=modele("SOUS_TITRAGE"),
            modele_controle=modele("CONTROLE"),
            modele_retours=modele("RETOURS"),
            # Offre gratuite de Groq : peu de jetons par minute, on plafonne la réponse.
            ia_max_jetons=int(_env("IA_MAX_JETONS", "6000" if groq else "0")),
            # gpt-oss ne lit pas d'images : contrôle qualité sur le texte seul, sauf IA_IMAGES=oui (modèle de vision).
            ia_images=_env("IA_IMAGES", "non" if groq else "oui").lower() in ("oui", "1", "true", "yes"),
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
