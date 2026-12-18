"""Les trois agents IA, sur Mistral ou Groq (sous-titrage, contrôle qualité, retours).

Prompts système et schémas de sortie : repris mot pour mot des workflows d'origine (oncue/prompts/).
Les fonctions ci-dessous reproduisent les expressions n8n qui composaient les messages.
"""
import json
import math
import re
from pathlib import Path

from . import ia
from .textes import js_fixe, js_ou, json_js, resume_style

DOSSIER = Path(__file__).resolve().parent / "prompts"
SCHEMAS = json.loads((DOSSIER / "schemas.json").read_text(encoding="utf-8"))


def _modele(nom, valeurs=None):
    texte = (DOSSIER / nom).read_text(encoding="utf-8")
    for cle, val in (valeurs or {}).items():
        texte = texte.replace("{{" + cle + "}}", str(val))
    return texte


def _sous(d, *cles):
    for c in cles:
        d = d.get(c) if isinstance(d, dict) else None
        d = js_ou(d, {})
    return d


def _joindre(valeur):
    return ", ".join(str(x) for x in valeur) if isinstance(valeur, list) else str(valeur)


# Ajout à nos consignes (absent des workflows d'origine) : un commentaire peut demander un changement d'apparence.
CONSIGNE_STYLE = ("Si un commentaire demande un changement d'apparence (couleur du texte ou des mots-clés, police, taille, "
                  "casse, position, ombre), mets-le dans style en reprenant EXACTEMENT les clés du « Style actuel » "
                  "(ex. « texte en rouge » → {\"couleurs\": {\"texte\": \"#FF0000\"}} ; « plus gros » → "
                  "{\"police\": {\"taille_px\": …}}), couleurs en #RRGGBB. Ne mets que ce qui change ; sinon style = {}. "
                  "Réponds aussi à ce commentaire (ce qui change).")


# --------------------------------------------------------------------------- agent sous-titrage
def systeme_sous_titrage(client, client_code):
    style = js_ou(client.get("style"), {}) if isinstance(client, dict) else {}
    qui = "ce client (style par défaut)" if client.get("code") == "default" else js_ou(client.get("nom"), client_code)
    return _modele("sous_titrage_systeme.txt", {
        "qui": qui,
        "mots_cibles": js_ou(_sous(style, "mise_en_page").get("mots_cibles_par_bloc"), "3-6"),
        "mots_max": js_ou(_sous(style, "mise_en_page").get("mots_max_par_bloc"), 7),
        "frequence": js_ou(_sous(style, "mots_cles").get("frequence"), "environ 1 bloc sur 4"),
        "effets": _joindre(js_ou(_sous(style, "impact").get("effets_autorises"), ["gras", "agrandi", "capitales"])),
        "genres": _joindre(js_ou(style.get("genres_autorises") if isinstance(style, dict) else None,
                                 ["corporate", "impact", "karaoke"])),
    })


def _extrait_skill(skill_md):
    s = str(skill_md or "")
    i, j = s.find("## 7."), s.find("## 8.")
    k = s[i:(j if j > i else i + 1500)] if i >= 0 else s[:1000]
    return k[:1400]


def _glossaire_texte(glossaire):
    try:
        g = json.loads(glossaire)
        return "; ".join(str(x.get("ecrire", "undefined")) + (" (" + str(x["note"]) + ")" if x.get("note") else "")
                         for x in g)
    except (ValueError, TypeError, AttributeError):
        return str(glossaire or "")[:500]


def texte_sous_titrage(tache):
    """tache : sortie de « Compiler les leçons (sous-titrage) » (title, client_code, skill_md, glossaire, mots,
    subs_precedents, commentaires, lecons, style)."""
    t = (f"Vidéo : {tache['title']} (client {tache['client_code']})\n\n"
         f"## Style du client (extrait de sa skill)\n{_extrait_skill(tache.get('skill_md'))}\n\n"
         f"## Glossaire (écrire exactement ainsi)\n{_glossaire_texte(tache.get('glossaire'))}\n\n"
         f"## Transcription mot|début|fin (secondes)\n" + re.sub(r"(\d+\.\d)\d", r"\1", str(tache.get("mots", ""))))
    if tache.get("subs_precedents"):
        t += "\n\n## Sous-titres précédents\n" + tache["subs_precedents"] + "\n\n## Commentaires de relecture\n" + tache.get("commentaires", "")
    elif tache.get("commentaires"):    # régénération sans sous-titres de base : consignes à appliquer dès maintenant
        t += ("\n\n## Commentaires des relecteurs (à appliquer dans ces sous-titres)\n" + tache["commentaires"])
    if tache.get("commentaires"):
        t += ("\n\n## Style actuel (clés exactes, pour un changement d'apparence demandé)\n" + resume_style(tache.get("style"))
              + "\n" + CONSIGNE_STYLE)
    if tache.get("lecons"):
        t += "\n\n## Leçons apprises (erreurs passées à éviter)\n" + tache["lecons"]
    try:
        s = json.loads(tache.get("style") or "{}")
        if isinstance(s, dict) and isinstance(s.get("contenu"), dict) and s["contenu"].get("emojis"):
            t += ("\n\n## Emojis\nCe client veut des emojis : ajoute le champ \"emoji\" (un seul emoji, en rapport avec le sens) "
                  "sur environ 1 sous-titre sur 4, pas plus, de préférence sur les idées fortes. Jamais d'emoji sur un "
                  "sous-titre de chiffres ou de nom propre seul.")
    except ValueError:
        pass
    return t


def sous_titrer(cfg, client, tache):
    """Agent sous-titrage : temperature 0.2, maxOutputTokens 10000, 3 essais espacés de 3 s."""
    return ia.agent(cfg.ia, cfg.modele_sous_titrage, systeme_sous_titrage(client, tache["client_code"]),
                         texte_sous_titrage(tache), SCHEMAS["sous_titrage"], temperature=0.2, max_jetons=10000,
                         essais=3, attente_s=3)


# --------------------------------------------------------------------------- agent contrôle qualité
def garder_2_captures(chemins):
    """Le modèle de vision est limité en entrée : on garde 2 captures (au tiers et aux deux tiers de la vidéo)."""
    def num(p):
        m = re.search(r"capture_(\d+)\.jpg$", str(p))
        return int(m.group(1)) if m else 0
    noms = sorted((p for p in chemins if re.search(r"capture_\d+\.jpg$", str(p))), key=num)
    if len(noms) <= 2:
        return noms
    return [noms[math.floor(len(noms) / 3)], noms[math.floor(2 * len(noms) / 3)]]


def _ligne_controle(s):
    t = js_fixe(s.get("start"), 1) + "-" + js_fixe(s.get("end"), 1) + " " + str(s.get("text")).replace("\n", " ")
    if isinstance(s.get("highlight"), list) and s["highlight"]:
        t += " <" + ",".join(map(str, s["highlight"])) + ">"
    if isinstance(s.get("accent"), list) and s["accent"]:
        t += " ~" + ",".join(map(str, s["accent"])) + "~"
    if s.get("genre"):
        t += " [" + str(s["genre"]) + "]"
    if isinstance(s.get("impact"), list) and s["impact"]:
        t += " {impact}"
    return t


def texte_controle(retour, lecons=""):
    """retour : équivalent du corps renvoyé par le robot en fin de rendu (client_code, attempt, subs, style, errors)."""
    try:
        subs = "\n".join(_ligne_controle(s) for s in json.loads(retour.get("subs")))
    except (ValueError, TypeError, AttributeError):
        subs = str(retour.get("subs") or "")[:1500]
    try:
        s = json.loads(retour.get("style") or "{}")
        resume = {}
        for cle, (bloc, champ) in (("police", ("police", "famille")), ("texte", ("couleurs", "texte")),
                                   ("accent", ("couleurs", "mot_cle_accent"))):
            v = s.get(bloc)
            v = v.get(champ) if isinstance(v, dict) else (v if v in (None, False, 0, "") else None)
            if v is not None:
                resume[cle] = v
        style = json_js(resume)
    except (ValueError, AttributeError):
        style = ""
    t = (f"Contrôle du rendu – client {retour.get('client_code', '')}, tentative {retour.get('attempt', '')}.\n"
         "Les images jointes sont 2 captures de la vidéo rendue.\n\n"
         "## Sous-titres utilisés (début-fin texte <mot-clé blanc> ~mot accentué~ [genre] {impact})\n" + subs +
         "\n\n## Style appliqué (résumé)\n" + style +
         "\n\n## Remarques du runner\n" + (retour.get("errors") or "aucune"))
    if lecons:
        t += "\n\n## Leçons apprises (erreurs déjà vues, à vérifier en priorité)\n" + lecons
    return t


def systeme_controle(client_code):
    qui = "ce client (style par défaut)" if client_code == "default" else (client_code or "ce client")
    return _modele("controle_systeme.txt", {"qui": qui})


def controler(cfg, retour, captures, lecons=""):
    """Agent contrôle qualité : 2 essais ; en cas d'erreur, la sortie est vide (le rendu passe, comme dans n8n)."""
    texte = texte_controle(retour, lecons)
    images = garder_2_captures(captures) if cfg.ia_images else []
    if not images:     # modèle sans lecture d'images (ex. gpt-oss sur Groq) : contrôle sur le texte seul
        texte = texte.replace("Les images jointes sont 2 captures de la vidéo rendue.",
                              "Aucune capture n'est jointe : contrôle les sous-titres et le style sur le texte seul.")
    try:
        return ia.agent(cfg.ia, cfg.modele_controle, systeme_controle(retour.get("client_code")), texte,
                        SCHEMAS["controle"], temperature=0.2, max_jetons=8192, images=images, essais=2, attente_s=3)
    except ia.ErreurIA as e:
        print("Contrôle qualité indisponible, rendu accepté :", e)
        return {}


# --------------------------------------------------------------------------- agent retours
def repondre_commentaires(cfg, prompt):
    """Agent retours : temperature 0.2, maxOutputTokens 8192, 3 essais espacés de 3 s."""
    return ia.agent(cfg.ia, cfg.modele_retours, _modele("retours_systeme.txt") + "\n10. Style : " + CONSIGNE_STYLE, prompt,
                         SCHEMAS["retours"], temperature=0.2, max_jetons=8192, essais=3, attente_s=3)
