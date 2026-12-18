"""Outils texte repris des nœuds de code n8n d'origine (même comportement, réécrit en Python)."""
import json
import math
import re
import unicodedata
from decimal import ROUND_HALF_UP, Decimal


def js_ou(*valeurs):
    """Équivalent de `a || b || c` en JavaScript : la première valeur « vraie » au sens de JS.
    Attention : en JS, un tableau ou un objet vide est vrai (contrairement à Python)."""
    for v in valeurs:
        if v is None or v is False or v == "" or (isinstance(v, (int, float)) and not isinstance(v, bool) and (v == 0 or math.isnan(v))):
            continue
        return v
    return valeurs[-1] if valeurs else None


def js_fixe(x, n):
    """Number(x).toFixed(n) : arrondi « au plus grand » sur la valeur binaire exacte (1.25 → "1.3", 1.005 → "1.00"),
    alors que le format Python arrondit au pair (1.25 → "1.2")."""
    try:
        v = float(x if x is not None else 0) if not isinstance(x, str) or x.strip() else 0.0
    except (TypeError, ValueError):
        return "NaN"
    if math.isnan(v):
        return "NaN"
    if math.isinf(v) or abs(v) >= 1e21:
        return ("-" if v < 0 else "") + ("Infinity" if math.isinf(v) else repr(abs(v)))
    texte = str(Decimal(abs(v)).quantize(Decimal(1).scaleb(-n), rounding=ROUND_HALF_UP))
    return ("-" + texte) if v < 0 else texte


def json_js(valeur):
    """JSON.stringify : sans espaces, accents gardés."""
    return json.dumps(valeur, ensure_ascii=False, separators=(",", ":"))


def analyser(v):
    """parse() des nœuds n8n : objet tel quel, texte JSON décodé, sinon None."""
    if not v:
        return None
    if isinstance(v, str):
        try:
            return json.loads(v)
        except ValueError:
            return None
    return v


def norm(s):
    """String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')"""
    t = unicodedata.normalize("NFD", str(s or ""))
    t = "".join(c for c in t if not ("\u0300" <= c <= "\u036f")).lower()
    return re.sub(r"[^a-z0-9]+", "", t)


# ---------------------------------------------------------------------------------------------
# Typographie française des sous-titres (filet de sécurité après l'IA) :
# majuscule en début de vidéo et après . ! ?, même d'un sous-titre au suivant ; espaces propres ;
# « ... » → « … ». Les mots-clés (highlight, accent, impact) suivent la nouvelle écriture.
# ---------------------------------------------------------------------------------------------
def _suivre(texte, mot):
    if not isinstance(mot, str) or not mot or mot in texte:
        return mot
    i = texte.lower().find(mot.lower())
    return texte[i:i + len(mot)] if i >= 0 else mot


def _majuscule_si_minuscule(m):
    avant, lettre = m.group(1), m.group(2)
    return avant + (lettre.upper() if lettre.islower() else lettre)


_APRES_POINT = re.compile(r"([.!?]\s+[\"«“(]?\s*)(\w)")
_DEBUT = re.compile(r"^([\"«“(]?\s*)(\w)")
_FIN_PHRASE = re.compile(r"[.!?][\"»”)]*$")


def corriger_sous_titres(subs):
    if not isinstance(subs, list):
        return subs
    debut = True
    for s in subs:
        if not isinstance(s, dict) or not isinstance(s.get("text"), str):
            continue
        t = re.sub(r"[ \t]+", " ", s["text"])
        t = re.sub(r" *\n *", "\n", t).strip()
        t = re.sub(r"\.{3,}", "…", t)
        t = re.sub(r" +([,.…])", r"\1", t)
        t = re.sub(r",(?=[^\s0-9])", ", ", t)
        t = _APRES_POINT.sub(_majuscule_si_minuscule, t)
        if debut:
            t = _DEBUT.sub(_majuscule_si_minuscule, t, count=1)
        if t != s["text"]:
            s["text"] = t
            for k in ("highlight", "accent"):
                if isinstance(s.get(k), list):
                    s[k] = [_suivre(t, w) for w in s[k]]
            if isinstance(s.get("impact"), list):
                s["impact"] = [dict(x, texte=_suivre(t, x["texte"])) if isinstance(x, dict) and isinstance(x.get("texte"), str) else x
                               for x in s["impact"]]
        debut = bool(_FIN_PHRASE.search(t))
    return subs


def echapper_html(s):
    return str("" if s is None else s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


# --------------------------------------------------------------------------- style demandé dans un commentaire
def fusion_style(base, ajout):
    """Applique les changements de style proposés par l'IA (ex. {"couleurs": {"texte": "#FF0000"}}) sans perdre
    le reste du style : fusion en profondeur (avant, la rubrique entière était remplacée)."""
    sortie = dict(base) if isinstance(base, dict) else {}
    if not isinstance(ajout, dict):
        return sortie
    for cle, val in ajout.items():
        if isinstance(val, dict) and isinstance(sortie.get(cle), dict):
            sortie[cle] = fusion_style(sortie[cle], val)
        else:
            sortie[cle] = val
    return sortie


def resume_style(style):
    """Les réglages qu'un relecteur demande souvent de changer, avec leurs clés exactes (pour l'IA)."""
    if isinstance(style, str):
        try:
            style = json.loads(style or "{}")
        except ValueError:
            style = {}
    if not isinstance(style, dict):
        return "{}"
    garder = {"couleurs": None, "police": ("famille", "taille_px", "casse", "graisse"),
              "ombre": ("active", "couleur"), "mise_en_page": ("centre_bloc_y_px", "alignement", "lignes_max")}
    resume = {}
    for rubrique, cles in garder.items():
        v = style.get(rubrique)
        if isinstance(v, dict):
            resume[rubrique] = {k: x for k, x in v.items() if cles is None or k in cles}
    return json.dumps(resume, ensure_ascii=False)
