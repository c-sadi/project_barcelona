"""Clients du robot et styles : reconnaissance de la marque, fusion des réglages de l'éditeur, synchronisation.

Repris des nœuds « Trouver le client dans le titre », « Préparer le style du client », « Préparer le client
(plateforme) », « Préparer la synchro » et « Choisir les vidéos à re-rendre ».
"""
import copy
import json
import time

from .textes import analyser, json_js, norm

GENRES = ("corporate", "impact", "karaoke")

# Réglages gérés par l'éditeur Oncue : seules ces clés remplacent celles du robot.
CLES_EDITEUR = {
    "police": ["famille", "fichier", "graisse", "nom_ass", "fallback", "fichier_fallback", "taille_px", "casse",
               "famille_mot_cle", "url"],
    "couleurs": ["texte", "texte_inactif", "mot_cle_accent", "mot_cle_principal", "mot_cle_secondaire"],
    "mots_cles": ["actif", "echelle", "max_par_bloc", "gras", "couleurs_tournantes"],
    "ombre": ["active", "couleur", "flou_px", "opacite", "decalage_px"],
    "animation": ["mode", "duree_fade_ms", "bloc", "variantes"],
    "mise_en_page": ["interligne", "lignes_max", "largeur_max_px", "centre_x_px", "centre_bloc_y_px", "mots_max_par_bloc"],
    "contenu": ["ponctuation", "emojis", "afficher_silences"],
}


def _alias(c):
    a = c.get("alias")
    if isinstance(a, str):
        a = analyser(a) or []
    return a if isinstance(a, list) else []


def trouver_dans_titre(clients, marque, titre):
    """Client dont le code, le nom ou un alias apparaît dans « marque + titre » (le plus long l'emporte).
    Aucun : la ligne « default » avec inconnu=True ; ni l'un ni l'autre : {}."""
    t = norm((marque or "") + " " + (titre or ""))
    meilleur, longueur, terme = None, 0, ""
    for c in clients:
        if not c or not c.get("code"):
            continue
        for candidat in [c.get("code"), c.get("nom"), *_alias(c)]:
            n = norm(candidat)
            if len(n) >= 3 and n in t and len(n) > longueur:
                meilleur, longueur, terme = c, len(n), candidat
    if not meilleur:
        defaut = next((c for c in clients if c and c.get("code") == "default"), None)
        if defaut:
            return {**defaut, "matched_term": "", "inconnu": True}
        return {}
    return {**meilleur, "matched_term": terme}


def trouver_par_nom(clients, nom):
    """findClient() de la synchro : même logique sur le seul nom de la marque, sans le client « default »."""
    t = norm(nom)
    meilleur, longueur = None, 0
    for c in clients:
        if not c or not c.get("code") or str(c["code"]).lower() == "default":
            continue
        for candidat in [c.get("code"), c.get("nom"), *_alias(c)]:
            n = norm(candidat)
            if len(n) >= 3 and n in t and len(n) > longueur:
                meilleur, longueur = c, len(n)
    return meilleur


def _choisir(src, cles):
    return {k: src[k] for k in cles if isinstance(src, dict) and k in src}


def fusionner(style_robot, style_editeur):
    """Seuls les réglages de l'éditeur remplacent ceux du robot ; toutes les autres clés sont gardées."""
    cur = analyser(style_robot) or {}
    s = style_editeur
    m = copy.deepcopy(cur)
    for bloc, cles in CLES_EDITEUR.items():
        if bloc == "contenu":
            continue
        m[bloc] = {**(cur.get(bloc) or {}), **_choisir(s.get(bloc), cles)}
    if "contour" in s:
        m["contour"] = s["contour"]
    if "mise_en_valeur" in s:
        m["mise_en_valeur"] = s["mise_en_valeur"]
    m["contenu"] = {**(cur.get("contenu") or {}), **_choisir(s.get("contenu"), CLES_EDITEUR["contenu"])}
    return m


def client_depuis_marque(marque):
    """« Préparer le client (plateforme) » : le style choisi sur la plateforme devient une ligne de Clients."""
    pack = analyser(marque.get("style"))
    style = analyser(pack.get("style")) if isinstance(pack, dict) else None
    code = norm(marque.get("name")) or "client"
    alias = list(dict.fromkeys([str(marque.get("name")).lower(), code]))
    return {"code": code, "nom": marque.get("name"), "menu_label": marque.get("name"), "alias": alias,
            "style": style or {}, "glossaire": [], "actif": True,
            "skill_md": (pack.get("skill_md") if isinstance(pack, dict) else "") or ""}


def client_depuis_decision(clients, decision):
    """« Préparer le style du client » : copie du style par défaut avec le nom, les alias et la couleur choisis."""
    tous = [c for c in clients if c and c.get("code")]
    defaut = next((c for c in tous if c["code"] == "default"), {})
    code = norm(decision.get("nom")) or "client"
    pris = {str(c["code"]).lower() for c in tous} | {"default", *GENRES}
    while code in pris:
        code += "2"
    base = copy.deepcopy(analyser(defaut.get("style")) or {})
    base["client"] = decision.get("nom")
    base["code"] = code.upper()
    couleur = decision.get("couleur") or ""
    if len(couleur) == 7 and couleur.startswith("#") and all(ch in "0123456789abcdefABCDEF" for ch in couleur[1:]):
        base["couleurs"] = {**(base.get("couleurs") or {}), "mot_cle_accent": couleur}
        base["impact"] = {**(base.get("impact") or {}), "couleur": couleur}
    return {"code": code, "nom": decision.get("nom"), "menu_label": decision.get("nom"),
            "alias": list(decision.get("alias") or []), "style": base, "glossaire": [], "actif": True,
            "skill_md": defaut.get("skill_md") or ""}


def preparer_synchro(marques, clients):
    """« Préparer la synchro » : actions mettre_a_jour / reprendre / introuvable (jamais sur le client default)."""
    clients = [c for c in clients if c and c.get("code") and str(c["code"]).lower() != "default"]
    actions = []
    for b in marques:
        pack = analyser(b.get("style"))
        if b.get("style_sync") == "update_pending":
            c = trouver_par_nom(clients, b.get("name"))
            s = analyser(pack.get("style")) if isinstance(pack, dict) else None
            if not c or not s:
                actions.append({"action": "introuvable", "brand_id": b["id"], "brand": b.get("name")})
                continue
            actions.append({"action": "mettre_a_jour", "brand_id": b["id"], "brand": b.get("name"),
                            "client_code": c["code"], "style": fusionner(c.get("style"), s)})
        elif not pack and not b.get("style_sync"):
            c = trouver_par_nom(clients, b.get("name"))
            cs = analyser(c.get("style")) if c else None
            if not cs:
                continue
            actions.append({"action": "reprendre", "brand_id": b["id"], "brand": b.get("name"), "client_code": c["code"],
                            "pack": {"style": cs, "skill_md": c.get("skill_md") or ""}})
    return actions


def synchroniser(db):
    """Workflow « Synchro des styles » (anciennement toutes les 2 minutes)."""
    marques = db.lire("brands")
    clients = db.lire("Clients", {"actif": "is.true"})
    bilan = {"mettre_a_jour": 0, "reprendre": 0, "introuvable": 0}
    for a in preparer_synchro(marques, clients):
        if a["action"] == "mettre_a_jour":
            db.modifier("Clients", {"code": f"eq.{a['client_code']}"}, {"style": a["style"]})
            db.modifier("brands", {"id": f"eq.{a['brand_id']}", "style_sync": "eq.update_pending"}, {"style_sync": "done"})
        elif a["action"] == "reprendre":
            db.modifier("brands", {"id": f"eq.{a['brand_id']}"}, {"style": a["pack"], "style_sync": "done"})
        else:
            db.modifier("brands", {"id": f"eq.{a['brand_id']}"}, {"style_sync": "introuvable"})
        bilan[a["action"]] += 1
    return bilan


def style_pour_marque(marque, clients):
    """« Préparer le style » d'« Appliquer le style tout de suite » : (client_code, style fusionné) ou None."""
    clients = [c for c in clients if c and c.get("code") and str(c["code"]).lower() != "default"]
    c = trouver_par_nom(clients, marque.get("name"))
    pack = analyser(marque.get("style"))
    s = analyser(pack.get("style")) if isinstance(pack, dict) else None
    if not c or not s:
        return None
    return c["code"], fusionner(c.get("style"), s)


def videos_a_rerendre(videos, versions, commentaires, jobs, client_code, style, seule=None):
    """Vidéos qui reçoivent le nouveau style tout de suite. Exclues : approuvées, en échec, en cours (sous-titrage
    ou régénération), avec des commentaires non résolus, démos. `seule` limite à une vidéo (bouton « Relancer »)."""
    videos = [v for v in videos if v and v.get("id") and (not seule or v["id"] == seule)]
    versions = [v for v in versions if v and v.get("id")]
    ouverts = {c.get("video_id") for c in commentaires if c and c.get("id") and not c.get("parent_id")}
    jobs = [j for j in jobs if j and j.get("job_id")]

    def occupe(s):
        return s in ("pending", "taken")

    sortie = []
    for k, v in enumerate(videos):
        if v.get("is_demo") or v.get("status") in ("approved", "failed") or occupe(v.get("regen_state")) or v["id"] in ouverts:
            continue
        vs = sorted((x for x in versions if x.get("video_id") == v["id"]), key=lambda x: x.get("number") or 0, reverse=True)
        if not vs or occupe(vs[0].get("subtitle_state")):
            continue
        js = sorted((j for j in jobs if j.get("platform_video_id") == v["id"] and j.get("status") in ("review", "approved") and j.get("subs")),
                    key=lambda j: str(j.get("dispatched_at") or j.get("created_at") or ""), reverse=True)
        if not js:
            continue
        job = js[0]
        orig = next((x for x in versions if x["id"] == job.get("platform_version_id")), None)
        if not orig or not orig.get("storage_path"):
            continue
        sortie.append({
            "video_id": v["id"], "storage_path": orig["storage_path"],
            "job_id": f"style-{str(v['id'])[:8]}-{int(time.time() * 1000)}-{len(sortie)}",
            "title": job.get("title") or v.get("title"), "client_code": client_code,
            "revision": int(job.get("revision") or 0) + 1, "platform_version_id": job.get("platform_version_id"),
            "subs": job["subs"] if isinstance(job["subs"], str) else json_js(job["subs"]),
            "style": json_js(style),
        })
    return sortie
