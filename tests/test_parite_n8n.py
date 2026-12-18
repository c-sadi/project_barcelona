"""Le portage Python donne-t-il exactement le même résultat que le code JavaScript des nœuds n8n d'origine ?

Le code JS est lu dans n8n/origine/ (exports d'origine, gardés en local et ignorés par git car ils contiennent
les adresses de l'équipe d'origine) et exécuté par Node. Sans ces fichiers ou sans Node, ces tests sont sautés.
"""
import copy
import json
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from oncue import styles
from oncue.moteur import Moteur
from oncue.textes import corriger_sous_titres

RACINE = Path(__file__).resolve().parent.parent
ORIGINE = RACINE / "n8n" / "origine"
HARNAIS = Path(__file__).parent / "js" / "executer_noeud.js"

pytestmark = pytest.mark.skipif(not ORIGINE.exists() or not shutil.which("node"),
                                reason="exports n8n d'origine ou Node absents")


def code(fichier, noeud):
    w = json.loads((ORIGINE / fichier).read_text(encoding="utf-8"))
    return next(n for n in w["nodes"] if n["name"] == noeud)["parameters"]["jsCode"]


PRINCIPAL = "Devpost-Workflow-6.json"


def js(fichier, noeud, entree=(), noeuds=None):
    e = {"code": code(fichier, noeud), "input": list(entree), "noeuds": noeuds or {}}
    p = subprocess.run(["node", str(HARNAIS)], input=json.dumps(e), capture_output=True, text=True, timeout=30)
    assert p.returncode == 0, p.stderr
    return json.loads(p.stdout)


# ------------------------------------------------------------------ typographie
TEXTES = ["bonjour à tous", "ça va ? oui... très bien", "  trop   d'espaces , ici .et là", "« et voilà ! » non",
          "fin.", "élan vital. été chaud", "a,b et 1,5 million", "(ok) super! génial ?  être", "Déjà bien.",
          "un\n deux . trois", "oui !! «  écoute »", "x... y", "bon ... jour"]


def _subs_aleatoires(r):
    subs = []
    for i in range(r.randint(1, 6)):
        t = r.choice(TEXTES)
        s = {"start": i, "end": i + 1, "text": t}
        mots = t.split()
        if mots and r.random() < 0.6:
            s["highlight"] = [r.choice(mots).lower()]
        if mots and r.random() < 0.3:
            s["accent"] = [r.choice(mots)]
        if mots and r.random() < 0.3:
            s["impact"] = [{"texte": r.choice(mots).lower(), "style": "x"}]
        subs.append(s)
    return subs


def test_typographie_identique():
    r = random.Random(7)
    lots = [_subs_aleatoires(r) for _ in range(60)]
    # le nœud « Corriger la typographie (contrôle) » corrige output.subs : on lui passe nos lots
    attendu = js(PRINCIPAL, "Corriger la typographie (contrôle)", [{"output": {"subs": s}} for s in lots])
    for lot, a in zip(lots, attendu):
        assert corriger_sous_titres(copy.deepcopy(lot)) == a["output"]["subs"]


# ------------------------------------------------------------------ reconnaissance de la marque
CLIENTS = [{"code": "default", "nom": "Défaut"}, {"code": "CGI", "nom": "CGI", "alias": ["cgi group"]},
           {"code": "EDHEC", "nom": "EDHEC Business School", "alias": ["edhec"]},
           {"code": "PSTB", "nom": "Paris School of Technology", "alias": ["pstb", "paris school"]},
           {"code": "AB", "nom": "AB"}, {"code": "ifa", "nom": "IFA Paris", "alias": []}]


@pytest.mark.parametrize("marque,titre", [("CGI", "Interview"), ("", "Témoignage EDHEC 2026"), ("Inconnue", "Vidéo"),
                                          ("Paris School of Technology", "x"), ("ÉDHEC", ""), ("ab", "ab"),
                                          ("IFA", "cgi group paris school")])
def test_trouver_le_client_identique(marque, titre):
    attendu = js(PRINCIPAL, "Trouver le client dans le titre", CLIENTS,
                 {"Extraire le client du titre": [{"marque": marque, "title": titre}]})[0]
    assert styles.trouver_dans_titre(CLIENTS, marque, titre) == attendu


def test_nouveau_client_identique():
    tous = CLIENTS[:1] + [{"code": "nouvellemarque", "nom": "x"}] + CLIENTS[1:]
    tous[0] = {**tous[0], "style": {"couleurs": {"texte": "#FFF"}, "impact": {"taille": 2}}, "skill_md": "# défaut"}
    for decision in ({"nom": "Nouvelle Marque", "alias": ["nm"], "couleur": "#12aB56"},
                     {"nom": "Élan", "couleur": "rouge"}, {"nom": "", "alias": []}):
        a = js(PRINCIPAL, "Préparer le style du client", [decision], {"Chercher le client": tous})[0]
        p = styles.client_depuis_decision(tous, decision)
        assert {**a, "alias": json.loads(a["alias"]), "style": json.loads(a["style"]), "glossaire": [], "actif": True} == p


# ------------------------------------------------------------------ leçons et glossaire
def test_compiler_lecons_identique():
    base = {"client_code": "CGI", "glossaire": json.dumps([{"ecrire": "CGI", "note": "maj"}]), "style": "{}"}
    lignes = [{"agent": "sous-titrage", "client": "CGI", "lecon": " Couper avant 42 caractères "},
              {"agent": "sous-titrage", "client": "EDHEC", "lecon": "autre client"},
              {"agent": "sous-titrage", "client": "", "lecon": "pour tous"}, {"lecon": ""}]
    ctx = {"lecons": ["Pas d'emoji", "  ", 3], "glossaire": [{"ecrire": "cgi"}, {"ecrire": "Oncue", "note": "n"}, {}]}
    a = js(PRINCIPAL, "Compiler les leçons (sous-titrage)", lignes,
           {"Préparer la tâche": [base], "Lire glossaire et mémoire (sous-titrage)": [ctx]})[0]
    passees = "\n".join("- " + l["lecon"].strip() for l in lignes if l.get("lecon") and l.get("client") in ("", "CGI"))
    assert Moteur.compiler_lecons(base, passees, ctx) == a


# ------------------------------------------------------------------ retours (régénération)
SUBS = [{"start": 0, "end": 1.25, "text": "bonjour à tous", "highlight": ["tous"], "accent": ["bonjour"]},
        {"start": 1.25, "end": 3, "text": "bienvenue chez cgi.", "impact": [{"texte": "cgi"}]},
        {"start": 3.5, "end": 5, "text": "à bientôt\nmerci"}]
VIDEO = {"id": "11111111-2222-3333-4444-555555555555", "title": "Interview"}
JOBS = [{"job_id": "a", "status": "review", "subs": json.dumps(SUBS), "style_json": "{}", "dispatched_at": "2026-12-01",
         "title": "Interview CGI", "revision": 0, "platform_version_id": "v1"},
        {"job_id": "b", "status": "failed", "subs": "[]", "style_json": "{}", "dispatched_at": "2026-12-09"},
        {"job_id": "c", "status": "approved", "subs": json.dumps(SUBS[:1]), "style_json": "{}", "dispatched_at": "2026-11-01"}]
COMMENTAIRES = [{"id": "x1", "version": 1, "body": "ancien", "resolved": False},
                {"id": "x2", "version": 2, "body": "Mettre CGI en majuscules", "time_sec": 2.1, "resolved": False},
                {"id": "x3", "version": 2, "body": "Global : plus gros", "time_sec": None, "resolved": False},
                {"id": "x4", "version": 2, "body": "déjà répondu", "time_sec": 4, "resolved": False},
                {"id": "x5", "version": 2, "parent_id": "x4", "body": "réponse"},
                {"id": "x6", "version": 2, "body": "résolu", "resolved": True},
                {"id": "x7", "version": 2, "body": "après la fin", "time_sec": 9.95, "resolved": False}]
CTX = {"organization_id": "org", "brand_id": None, "glossaire": [{"ecrire": "CGI", "note": "maj"}, {"note": "x"}],
       "lecons": ["Jamais d'emoji", ""]}


def _dossier_js(commentaires=COMMENTAIRES, jobs=JOBS, ctx=CTX):
    return js(PRINCIPAL, "Préparer le dossier des retours", [ctx],
              {"Lire les vidéos à modifier": [VIDEO], "Lire les commentaires (plateforme)": commentaires,
               "Lire les jobs de la vidéo": jobs})[0]


def _sans_raison(d):
    """Le moteur ajoute la raison d'un dossier vide (pour le suivi) ; le reste doit être identique à n8n."""
    return {k: v for k, v in d.items() if k not in ("raison", "raison_code")}


def test_dossier_des_retours_identique():
    a = _dossier_js()
    assert Moteur.preparer_dossier(VIDEO, COMMENTAIRES, JOBS, CTX) == a
    for c, j in (([], JOBS), (COMMENTAIRES, JOBS[1:2]), (COMMENTAIRES[:1], JOBS), (COMMENTAIRES, [])):
        assert _sans_raison(Moteur.preparer_dossier(VIDEO, c, j, {})) == _dossier_js(c, j, {})


def test_retouches_et_consignes_identiques():
    d = _dossier_js()
    sortie = {"reponses": [{"id": "c1", "reponse": "Corrigé"}, {"id": "c9", "reponse": "?"}, {"id": "c2"}],
              "retouches": [{"index": 1, "texte": " bienvenue chez CGI. "}, {"index": 0, "debut": 0.1, "fin": 1.2},
                            {"index": 7, "texte": "hors limite"}, {"index": 2, "debut": 4, "fin": 3}],
              "lecons": [{"id": "c1", "consigne": "  Écrire   CGI en majuscules "}, {"consigne": "jamais d'emoji"},
                         {"id": "c2", "consigne": "troisième ignorée"}]}
    a = js(PRINCIPAL, "Appliquer les retouches", [{"output": sortie}], {"Préparer le dossier des retours": [d]})
    lignes, change, nouveaux, job_id = Moteur.appliquer_retouches(d, sortie)
    assert lignes == [{k: x[k] for k in ("video_id", "version", "parent_id", "body")} for x in a]
    assert change is a[0]["changed"] and json.loads(nouveaux) == json.loads(a[0]["new_subs"])
    assert job_id.startswith("retour-11111111-")
    c = js(PRINCIPAL, "Préparer les consignes apprises", [{"output": sortie}], {"Préparer le dossier des retours": [d]})
    assert Moteur.consignes_apprises(d, sortie) == c


# ------------------------------------------------------------------ styles
STYLE_ROBOT = {"code": "CGI", "police": {"famille": "Inter", "taille_px": 60, "secret": 1}, "couleurs": {"texte": "#FFF"},
               "impact": {"couleur": "#E31937"}, "contenu": {"emojis": False, "autre": 2}}
STYLE_EDITEUR = {"police": {"famille": "Poppins", "inconnue": 3}, "couleurs": {"texte": "#000", "mot_cle_accent": None},
                 "ombre": {"active": True}, "contour": {"epaisseur": 2}, "contenu": {"emojis": True}, "impact": {"x": 1}}
MARQUES = [{"id": "b1", "name": "CGI", "style": {"style": STYLE_EDITEUR, "skill_md": ""}, "style_sync": "update_pending"},
           {"id": "b2", "name": "Inconnue", "style": {"style": STYLE_EDITEUR}, "style_sync": "update_pending"},
           {"id": "b3", "name": "EDHEC", "style": None, "style_sync": None},
           {"id": "b4", "name": "CGI bis", "style": json.dumps({"style": STYLE_EDITEUR}), "style_sync": "done"},
           {"id": "b5", "name": "IFA", "style": None, "style_sync": None}]
CLIENTS_ROBOT = [{"code": "default", "style": {"a": 1}}, {"code": "CGI", "nom": "CGI", "style": STYLE_ROBOT},
                 {"code": "EDHEC", "nom": "EDHEC", "alias": '["edhec bs"]', "style": json.dumps({"b": 2}), "skill_md": "# E"},
                 {"code": "IFA", "nom": "IFA", "style": None}]


def test_synchro_identique():
    a = js("Oncue___Synchro_des_styles.json", "Préparer la synchro", CLIENTS_ROBOT,
           {"Lire les workspaces (plateforme)": MARQUES})
    p = styles.preparer_synchro(MARQUES, CLIENTS_ROBOT)
    for x in a:
        for cle in ("style", "pack"):
            if cle in x:
                x[cle] = json.loads(x[cle])
    assert p == a


def test_appliquer_le_style_identique():
    fichier = "Oncue___Appliquer_le_style_tout_de_suite.json"
    a = js(fichier, "Préparer le style", CLIENTS_ROBOT, {"Lire le client (plateforme)": [MARQUES[0]]})[0]
    code_client, style = styles.style_pour_marque(MARQUES[0], CLIENTS_ROBOT)
    assert (code_client, style) == (a["client_code"], json.loads(a["style"]))

    videos = [{"id": "v-ok", "status": "requires_validation"}, {"id": "v-app", "status": "approved"},
              {"id": "v-demo", "is_demo": True}, {"id": "v-com"}, {"id": "v-occ", "regen_state": "taken"},
              {"id": "v-sans-job"}, {"id": "v-enc"}]
    versions = [{"id": "o1", "video_id": "v-ok", "number": 1, "storage_path": "v-ok/1.mp4"},
                {"id": "o2", "video_id": "v-ok", "number": 2, "subtitle_state": "done"},
                {"id": "o3", "video_id": "v-com", "number": 1, "storage_path": "p"},
                {"id": "o4", "video_id": "v-sans-job", "number": 1, "storage_path": "p"},
                {"id": "o5", "video_id": "v-enc", "number": 1, "storage_path": "p", "subtitle_state": "taken"}]
    commentaires = [{"id": "k", "video_id": "v-com"}, {"id": "r", "video_id": "v-ok", "parent_id": "z"}]
    jobs = [{"job_id": "j1", "platform_video_id": "v-ok", "status": "review", "subs": SUBS, "revision": 2,
             "platform_version_id": "o1", "dispatched_at": "2026-12-02", "title": "T"},
            {"job_id": "j2", "platform_video_id": "v-ok", "status": "failed", "subs": "[]", "dispatched_at": "2026-12-09"},
            {"job_id": "j3", "platform_video_id": "v-com", "status": "review", "subs": "[]", "platform_version_id": "o3"}]
    for seule in (None, "v-ok", "v-com"):
        sortie = js(fichier, "Choisir les vidéos à re-rendre", jobs,
                    {"Préparer le style": [a], "Style enregistré": [{"body": {"video_id": seule} if seule else {}}],
                     "Lire les vidéos du client": videos, "Lire les versions": versions,
                     "Lire les commentaires ouverts": commentaires})
        p = styles.videos_a_rerendre(videos, versions, commentaires, jobs, code_client, style, seule=seule)
        assert len(p) == len(sortie)
        for x, y in zip(p, sortie):
            assert x["job_id"].rsplit("-", 2)[0] == y["job_id"].rsplit("-", 2)[0]
            assert {**x, "job_id": 0, "revision": str(x["revision"]), "style": json.loads(x["style"])} == \
                   {**y, "job_id": 0, "style": json.loads(y["style"])}


# ------------------------------------------------------------------ messages envoyés aux agents
MODELE = Path(__file__).parent / "js" / "evaluer_modele.js"


def n8n_texte(noeud, champ, json_, noeuds):
    w = json.loads((ORIGINE / PRINCIPAL).read_text(encoding="utf-8"))
    p = next(n for n in w["nodes"] if n["name"] == noeud)["parameters"]
    modele = p["text"] if champ == "text" else p["options"]["systemMessage"]
    e = {"modele": modele, "json": json_, "noeuds": noeuds}
    r = subprocess.run(["node", str(MODELE)], input=json.dumps(e), capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    return r.stdout


SKILL = "# CGI\nintro\n## 7. Sous-titres\nToujours écrire CGI.\n" + "x" * 2000 + "\n## 8. Fin"
CLIENTS_AGENT = [
    {"code": "CGI", "nom": "CGI Inc.", "style": {"mise_en_page": {"mots_max_par_bloc": 5, "mots_cibles_par_bloc": "2-4"},
                                                  "impact": {"effets_autorises": ["gras"]}, "genres_autorises": ["impact"],
                                                  "contenu": {"emojis": True}}, "skill_md": SKILL},
    {"code": "default", "nom": "Défaut", "style": {}, "skill_md": "court"},
    {"code": "EDHEC", "nom": "", "style": {"mots_cles": {"frequence": "rarement"}}, "skill_md": ""},
]


@pytest.mark.parametrize("client", CLIENTS_AGENT, ids=lambda c: c["code"])
def test_messages_agent_sous_titrage_identiques(client):
    from oncue import agents
    tache = {"title": "Interview", "client_code": client["code"], "skill_md": client["skill_md"],
             "glossaire": json.dumps([{"ecrire": "CGI", "note": "maj"}, {"ecrire": "Oncue"}]),
             "mots": "bonjour|0.00|0.43 à|0.43|1.27", "subs_precedents": "", "commentaires": "",
             "lecons": "- Pas d'emoji" if client["code"] == "CGI" else "", "style": json.dumps(client["style"])}
    noeuds = {"Lire le client": [client], "Préparer la tâche": [tache]}
    assert agents.texte_sous_titrage(tache) == n8n_texte("Agent sous-titrage", "text", tache, noeuds)
    assert agents.systeme_sous_titrage(client, client["code"]) == \
        n8n_texte("Agent sous-titrage", "systeme", tache, noeuds)


@pytest.mark.parametrize("code_client,lecons", [("CGI", "- vérifier le contraste"), ("default", ""), ("", "")])
def test_messages_agent_controle_identiques(code_client, lecons):
    from oncue import agents
    corps = {"client_code": code_client, "attempt": "1", "subs": json.dumps(SUBS + [{"start": 6, "end": 7, "text": "z",
                                                                                     "genre": "impact", "impact": [{}]}]),
             "style": json.dumps({"police": {"famille": "Inter"}, "couleurs": {"texte": "#FFF"}}), "errors": ""}
    noeuds = {"Compiler les leçons (contrôle)": [{"lecons": lecons}]}
    assert agents.texte_controle(corps, lecons) == n8n_texte("Agent contrôle qualité", "text", {"body": corps}, noeuds)
    assert agents.systeme_controle(code_client) == n8n_texte("Agent contrôle qualité", "systeme", {"body": corps}, noeuds)
    corps["subs"] = "pas du json"
    corps["style"] = "{}"
    assert agents.texte_controle(corps, lecons) == n8n_texte("Agent contrôle qualité", "text", {"body": corps}, noeuds)


def test_message_systeme_retours_identique():
    from oncue import agents
    w = json.loads((ORIGINE / PRINCIPAL).read_text(encoding="utf-8"))
    p = next(n for n in w["nodes"] if n["name"] == "Agent retours")["parameters"]
    assert agents._modele("retours_systeme.txt") == p["options"]["systemMessage"]
