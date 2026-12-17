"""Génère supabase/migrations/20261217000110_oncue_clients_styles.sql à partir de styles/*.json et clients.json.

- « default » : actif (style de repli du robot).
- genres corporate / impact / karaoke : inactifs (choisis par l'agent, lus par code).
- styles des marques (EDHEC, CGI, Forvis Mazars…) : actifs, reconnus d'après le nom de la marque.
Rejouable : on conflict (code) do nothing, les lignes déjà modifiées ne sont pas écrasées.
Usage : python scripts/generer_seed_clients.py
"""
import json
import pathlib

RACINE = pathlib.Path(__file__).resolve().parent.parent
GENRES = ("corporate", "impact", "karaoke")
SORTIE = RACINE / "supabase" / "migrations" / "20261217000110_oncue_clients_styles.sql"


def sql_txt(v):
    return "null" if v is None else "'" + str(v).replace("'", "''") + "'"


def sql_json(v):
    return sql_txt(json.dumps(v, ensure_ascii=False)) + "::jsonb"


def main():
    clients = json.loads((RACINE / "clients.json").read_text(encoding="utf-8")).get("clients", [])
    alias_par_style = {c["style"]: c for c in clients}
    lignes = []
    for f in sorted((RACINE / "styles").glob("*.json")):
        nom_fichier = f.stem
        style = json.loads(f.read_text(encoding="utf-8"))
        if nom_fichier == "default":
            code, nom, label, actif = "default", "Par défaut", "Par défaut", True
        elif nom_fichier in GENRES:
            code, nom, label, actif = nom_fichier, style.get("client") or nom_fichier, nom_fichier.capitalize(), False
        else:
            code = (style.get("code") or nom_fichier).upper()
            nom = style.get("client") or code
            label, actif = nom, True
        info = alias_par_style.get(nom_fichier)
        alias = info["alias"] if info else sorted({nom.lower(), code.lower()})
        lignes.append("(" + ", ".join([sql_txt(code), sql_txt(nom), sql_txt(label), sql_json(alias),
                                        sql_json(style), "'[]'::jsonb", "''", "true" if actif else "false"]) + ")")
    sql = ("-- Généré par scripts/generer_seed_clients.py depuis styles/*.json : ne pas modifier à la main.\n"
           "insert into public.\"Clients\" (code, nom, menu_label, alias, style, glossaire, skill_md, actif)\nvalues\n  "
           + ",\n  ".join(lignes) + "\non conflict (code) do nothing;\n")
    SORTIE.write_text(sql, encoding="utf-8")
    print(f"{len(lignes)} lignes -> {SORTIE.relative_to(RACINE)}")


if __name__ == "__main__":
    main()
