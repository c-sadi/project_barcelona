"""Tâche de nuit (ticket IA-01) : pour chaque client, propose des règles à partir des corrections des monteurs.

Les règles arrivent avec le statut « en_attente » : rien ne s'applique tant qu'un humain ne les a pas validées
sur le site (écran « Règles à valider »).
Usage : python3 scripts/apprendre.py      (variables : SUPABASE_URL, SUPABASE_KEY, clés IA gratuites)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from agents import apprentissage, llm, supabase_rest  # noqa: E402


def main():
    if not supabase_rest.configure():
        sys.exit("SUPABASE_URL / SUPABASE_KEY absents")
    clients = supabase_rest.lire("Clients", "select=id,nom,workspace_id&actif=eq.true")
    bilan = []
    for c in clients:
        try:
            bilan.append(apprentissage.proposer_regles(c, journal=supabase_rest.journal_llm(None, c.get("workspace_id"))))
        except llm.ErreurIA as e:
            bilan.append({"client": c.get("nom"), "erreur": str(e)})
    print(json.dumps(bilan, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
