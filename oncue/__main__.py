"""Point d'entrée : python -m oncue <commande>

  plateforme                  versions à sous-titrer + vidéos à régénérer (« Vérifier la plateforme » / « Événement plateforme »)
  style --brand ID [--video ID] applique tout de suite le style d'une marque (« Appliquer le style tout de suite »)
  synchro                     synchro des styles plateforme ⇄ robot (« Synchro des styles »)
  tour                        synchro puis plateforme (passage programmé de GitHub Actions)
  alertes                     envoie seulement les e-mails d'alerte en file
  suivi [--video ID]          historique d'une vidéo (versions, jobs, commentaires, erreurs) : où ça bloque ?

Chaque commande se termine par l'envoi des e-mails d'alerte en file (public.alertes_courriel).

Toute erreur non prévue est écrite dans pipeline_errors (comme « Journaliser l'erreur » d'« Alertes d'échec »).
"""
import argparse
import os
import sys
import traceback

from . import styles, suivi
from .config import RACINE, Config
from .moteur import Moteur


def charger_env(chemin=RACINE / ".env"):
    """En local : lit .env (jamais commité) sans écraser les variables déjà définies."""
    if not chemin.exists():
        return
    for ligne in chemin.read_text(encoding="utf-8").splitlines():
        ligne = ligne.strip()
        if not ligne or ligne.startswith("#") or "=" not in ligne:
            continue
        nom, valeur = ligne.split("=", 1)
        os.environ.setdefault(nom.strip(), valeur.strip().strip('"').strip("'"))


def main(argv=None):
    p = argparse.ArgumentParser(prog="oncue", description="Moteur Oncue (remplace les workflows n8n)")
    sous = p.add_subparsers(dest="commande", required=True)
    sous.add_parser("plateforme")
    s = sous.add_parser("style")
    s.add_argument("--brand", required=True)
    s.add_argument("--video", default=None)
    sous.add_parser("synchro")
    sous.add_parser("tour")
    sous.add_parser("alertes")
    s = sous.add_parser("suivi")
    s.add_argument("--video", default=None, help="identifiant de la vidéo (les 8 premiers caractères suffisent)")
    s.add_argument("--nombre", type=int, default=5, help="sans --video : nombre de vidéos récentes")
    args = p.parse_args(argv)

    charger_env()
    cfg = Config.depuis_env()
    cfg.verifier()
    moteur = Moteur(cfg)
    if args.commande == "suivi":
        return suivi.afficher(moteur.db, args.video, args.nombre)
    try:
        if args.commande == "plateforme":
            print("Plateforme :", moteur.plateforme())
        elif args.commande == "style":
            print("Vidéos re-rendues :", moteur.appliquer_style(args.brand, args.video or None))
        elif args.commande == "alertes":
            pass
        elif args.commande == "synchro":
            print("Synchro des styles :", styles.synchroniser(moteur.db))
        else:
            print("Synchro des styles :", styles.synchroniser(moteur.db))
            print("Plateforme :", moteur.plateforme())
    except Exception as e:
        traceback.print_exc()
        try:
            moteur.db.inserer("pipeline_errors", {"source": "moteur", "workflow": f"oncue {args.commande}",
                                                  "step": moteur.phase or args.commande,
                                                  "message": f"{type(e).__name__} : {e}"[:1000],
                                                  "link": cfg.url_lancement})
        except Exception as e2:
            print("Journal des erreurs indisponible :", e2, file=sys.stderr)
        code = 1
    else:
        code = 0
    try:
        print("E-mails d'alerte envoyés :", moteur.envoyer_alertes())
    except Exception as e:
        print("E-mails d'alerte non envoyés :", e, file=sys.stderr)
        code = 1
    return code


if __name__ == "__main__":
    sys.exit(main())
