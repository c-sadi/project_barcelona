"""Parcours complets du moteur (même enchaînement que les workflows n8n), sans réseau."""
import json

import pytest

from oncue import agents, courriels, moteur, robot
from oncue.moteur import Moteur

VIDEO, V1, AGENCE, MARQUE = ("11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222",
                             "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444")
SUBS = [{"start": 0.0, "end": 1.5, "text": "bonjour à tous", "highlight": ["tous"]},
        {"start": 1.5, "end": 3.0, "text": "bienvenue chez cgi."}]


@pytest.fixture
def envois(monkeypatch):
    liste = []
    monkeypatch.setattr(courriels, "envoyer", lambda cfg, a, sujet, html: liste.append((a, sujet)) or True)
    return liste


@pytest.fixture
def plateforme(db):
    db.tables.update({
        "brands": [{"id": MARQUE, "name": "CGI", "agency_id": AGENCE, "style": None, "style_sync": "done"}],
        "videos": [{"id": VIDEO, "title": "Interview CGI", "brand_id": MARQUE, "agency_id": AGENCE,
                    "status": "to_subtitle", "regen_state": None}],
        "video_versions": [{"id": V1, "video_id": VIDEO, "number": 1, "storage_path": f"{VIDEO}/v1.mp4", "duration": 3,
                            "width": 1080, "height": 1920, "subtitle_state": "pending"}],
        "Clients": [{"code": "default", "nom": "Défaut", "actif": True, "style": {"couleurs": {"texte": "#FFFFFF"}},
                     "glossaire": [], "skill_md": ""},
                    {"code": "CGI", "nom": "CGI", "actif": True, "alias": ["cgi"], "email": "",
                     "style": {"client": "CGI", "couleurs": {"texte": "#FFFFFF", "mot_cle_accent": "#E31937"}},
                     "glossaire": [{"ecrire": "CGI", "note": "toujours en majuscules"}], "skill_md": "# CGI"}],
    })
    db.rpcs["agent_context"] = lambda a: {"organization_id": AGENCE, "brand_id": MARQUE,
                                          "glossaire": [{"ecrire": "Oncue", "note": ""}],
                                          "lecons": ["Pas d'emoji dans les sous-titres"]}
    return db


class FauxRobot:
    """Simule scripts/process.py : transcription puis rendu, avec un échec ou un blocage à la demande."""

    def __init__(self, echec=None, bloque=None):
        self.appels, self.echec, self.bloque = [], echec, bloque

    def __call__(self, cfg, phase, video, dossier, titre, client_code, job_id, revision, tentative, subs="", style=""):
        self.appels.append({"phase": phase, "client_code": client_code, "job_id": job_id, "revision": revision,
                            "tentative": tentative, "subs": subs, "style": style})
        base = {"phase": phase, "job_id": job_id, "revision": str(revision), "attempt": str(tentative), "title": titre,
                "client_code": client_code, "run_url": cfg.url_lancement}
        if self.bloque == phase:
            raise robot.DelaiDepasse(phase, 5)
        if self.echec == phase:
            return {**base, "status": "error", "errors": "ffmpeg a planté"}
        if phase == "transcription":
            mots = [{"word": "bonjour", "start": 0, "end": 0.4}, {"word": "à", "start": 0.4, "end": 0.5}]
            return {**base, "status": "success", "mots": json.dumps(mots)}
        mp4 = dossier / "subtitled.mp4"
        dossier.mkdir(parents=True, exist_ok=True)
        mp4.write_bytes(b"mp4")
        return {**base, "status": "success", "subs": subs, "style": style, "errors": "", "mp4": str(mp4),
                "srt": "", "captures": []}


@pytest.fixture
def faux(monkeypatch, tmp_path):
    def telecharger(url, dest, timeout=300):
        dest.write_bytes(b"video")
        return dest
    monkeypatch.setattr(moteur, "telecharger", telecharger)
    r = FauxRobot()
    monkeypatch.setattr(robot, "lancer", r)
    appels = {"sous_titrer": [], "controler": [], "retours": []}

    def sous_titrer(cfg, client, tache):
        appels["sous_titrer"].append(tache)
        return {"subs": json.loads(json.dumps(SUBS)), "style": {"animation": {"mode": "fade"}}, "notes": ""}

    def controler(cfg, retour, captures, lecons=""):
        appels["controler"].append((retour, lecons))
        return {"decision": "ok", "problemes": []}

    monkeypatch.setattr(agents, "sous_titrer", sous_titrer)
    monkeypatch.setattr(agents, "controler", controler)
    return {"robot": r, "agents": appels, "monkeypatch": monkeypatch}


def test_import_jusqu_a_la_version_sous_titree(cfg, plateforme, faux, envois):
    db = plateforme
    assert Moteur(cfg, db).plateforme() == {"styles": 0, "relances": 0, "versions": 1, "regenerations": 0}

    job = db.tables["Jobs"][0]
    assert job["job_id"] == V1 and job["client_code"] == "CGI" and job["status"] == "review"
    assert [a["phase"] for a in faux["robot"].appels] == ["transcription", "render"]
    tache = faux["agents"]["sous_titrer"][0]
    assert tache["mots"] == "bonjour|0.00|0.40 à|0.40|0.50"
    assert "- Pas d'emoji dans les sous-titres" in tache["lecons"]
    assert [g["ecrire"] for g in json.loads(tache["glossaire"])] == ["CGI", "Oncue"]
    rendu = faux["robot"].appels[1]
    # typographie corrigée avant le rendu ; style = style du client + réglages de l'agent
    assert json.loads(rendu["subs"])[0]["text"] == "Bonjour à tous"
    assert json.loads(rendu["subs"])[1]["text"] == "bienvenue chez cgi."  # pas de point avant : pas de majuscule
    assert json.loads(rendu["style"])["animation"] == {"mode": "fade"}

    v2 = [v for v in db.tables["video_versions"] if v["number"] == 2][0]
    assert v2["subtitle_state"] == "done" and v2["note"] == "Sous-titrée automatiquement" and v2["width"] == 1080
    assert db.depots[0][0] == "videos" and db.depots[0][1].startswith(f"{VIDEO}/v2-sous-titree-")
    assert db.tables["videos"][0]["status"] == "requires_validation"
    assert db.tables["video_versions"][0]["subtitle_state"] == "taken"
    assert envois == [("equipe@oncue.test", "Vidéo prête à valider : Interview CGI")]


def test_controle_qualite_refaire_une_fois(cfg, plateforme, faux, envois):
    db = plateforme
    decisions = iter([{"decision": "refaire", "problemes": ["CGI mal écrit"],
                       "subs": [{"start": 0, "end": 3, "text": "bonjour de CGI"}], "style": {"ombre": {"active": True}}},
                      {"decision": "refaire", "problemes": ["encore"]}])
    faux["monkeypatch"].setattr(agents, "controler", lambda *a, **k: next(decisions))
    Moteur(cfg, db).plateforme()
    rendus = [a for a in faux["robot"].appels if a["phase"] == "render"]
    assert [r["tentative"] for r in rendus] == [1, 2]
    assert json.loads(rendus[1]["subs"]) == [{"start": 0, "end": 3, "text": "Bonjour de CGI"}]
    style2 = json.loads(rendus[1]["style"])
    assert style2["ombre"] == {"active": True} and style2["animation"] == {"mode": "fade"}
    assert db.tables["agent_lecons"] == [{"agent": "sous-titrage", "client": "CGI", "lecon": "CGI mal écrit",
                                          "source": "contrôle qualité", "id": db.tables["agent_lecons"][0]["id"],
                                          "created_at": db.tables["agent_lecons"][0]["created_at"]}]
    # la 2e tentative est acceptée même si le contrôle demande encore une reprise
    assert db.tables["Jobs"][0]["status"] == "review"
    assert len([v for v in db.tables["video_versions"] if v["number"] == 2]) == 1


def test_echec_du_robot(cfg, plateforme, faux, envois):
    db = plateforme
    faux["robot"].echec = "render"
    Moteur(cfg, db).plateforme()
    assert db.tables["Jobs"][0]["status"] == "failed"
    erreur = db.tables["pipeline_errors"][0]
    assert (erreur["source"], erreur["step"], erreur["message"], erreur["video_id"]) == ("robot", "render", "ffmpeg a planté", VIDEO)
    assert db.tables["videos"][0]["regen_state"] == "done"
    assert len(db.tables["video_versions"]) == 1      # pas de nouvelle version


def test_blocage_plus_de_5_minutes(cfg, plateforme, faux, envois):
    db = plateforme
    faux["robot"].bloque = "transcription"
    Moteur(cfg, db).plateforme()
    job = db.tables["Jobs"][0]
    assert (job["status"], job["etape"]) == ("failed", "echec-delai")
    assert any("bloqué" in s.lower() for _, s in envois)
    assert db.tables["pipeline_errors"][0]["step"] == "transcription"


def test_marque_inconnue_puis_decisions(cfg, plateforme, faux, envois):
    db = plateforme
    db.tables["brands"][0]["name"] = "Nouvelle Marque"
    db.tables["videos"][0]["title"] = "Interview"
    m = Moteur(cfg, db)
    m.plateforme()
    assert db.tables["video_versions"][0]["subtitle_state"] == "attente_marque"
    decision = db.tables["decisions_marque"][0]
    assert decision["video_id"] == VIDEO and decision["version_id"] == V1 and decision.get("action") is None
    assert envois == [("equipe@oncue.test", "Marque non reconnue : Interview")]
    assert "Jobs" not in db.tables

    # Toujours sans réponse : pas de deuxième e-mail
    db.tables["video_versions"][0]["subtitle_state"] = "pending"
    m.plateforme()
    assert len(envois) == 1 and len(db.tables["decisions_marque"]) == 1

    # « Créer un style » depuis le lien de l'e-mail : nouveau client copié du style par défaut, avec la couleur choisie
    decision.update(action="creer", nom="Nouvelle Marque", alias=["nm"], couleur="#123456")
    db.tables["decisions_marque"] = [decision]
    db.tables["video_versions"][0]["subtitle_state"] = "pending"
    m.plateforme()
    client = next(c for c in db.tables["Clients"] if c["nom"] == "Nouvelle Marque")
    assert client["code"] == "nouvellemarque" and client["style"]["couleurs"]["mot_cle_accent"] == "#123456"
    assert db.tables["Jobs"][0]["client_code"] == "nouvellemarque" and db.tables["Jobs"][0]["status"] == "review"


@pytest.mark.parametrize("action,etat,code", [("arreter", "arrete", None), ("continuer", "taken", "default")])
def test_decision_continuer_ou_arreter(cfg, plateforme, faux, envois, action, etat, code):
    db = plateforme
    db.tables["brands"][0]["name"] = "Inconnue"
    db.tables["videos"][0]["title"] = "Interview"
    db.tables["decisions_marque"] = [{"video_id": VIDEO, "action": action}]
    Moteur(cfg, db).plateforme()
    assert db.tables["video_versions"][0]["subtitle_state"] == etat
    assert (db.tables["Jobs"][0]["client_code"] if code else "Jobs" not in db.tables) == (code or True)


def test_regeneration_apres_commentaires(cfg, plateforme, faux, envois):
    db = plateforme
    db.tables["video_versions"][0]["subtitle_state"] = "done"
    db.tables["video_versions"].append({"id": "v2", "video_id": VIDEO, "number": 2, "storage_path": "x", "subtitle_state": "done"})
    db.tables["videos"][0].update(status="changes", regen_state="pending")
    db.tables["Jobs"] = [{"job_id": V1, "title": "Interview CGI", "client_code": "CGI", "status": "review", "revision": 0,
                          "platform_video_id": VIDEO, "platform_version_id": V1, "dispatched_at": "2026-12-16",
                          "subs": json.dumps(SUBS), "style_json": '{"client":"CGI"}'}]
    db.tables["comments"] = [{"id": "c-ancien", "video_id": VIDEO, "version": 1, "body": "vieux", "resolved": False},
                             {"id": "c-1", "video_id": VIDEO, "version": 2, "time_sec": 2.0, "body": "Écrire CGI en majuscules",
                              "resolved": False, "parent_id": None}]
    vu = {}

    def repondre(cfg, prompt):
        vu["prompt"] = prompt
        return {"reponses": [{"id": "c1", "reponse": "C'est corrigé."}],
                "retouches": [{"index": 1, "texte": "bienvenue chez CGI."}],
                "lecons": [{"id": "c1", "consigne": "Toujours écrire CGI en majuscules"},
                           {"id": "c1", "consigne": "Pas d'emoji dans les sous-titres"}]}
    faux["monkeypatch"].setattr(agents, "repondre_commentaires", repondre)

    assert Moteur(cfg, db).plateforme()["regenerations"] == 1
    assert "c1 à 2.0 s (sous-titre #1) : Écrire CGI en majuscules" in vu["prompt"]
    assert "#1 1.5-3.0 bienvenue chez cgi." in vu["prompt"]
    assert "## Consignes déjà en mémoire" in vu["prompt"]
    reponse = next(c for c in db.tables["comments"] if c.get("parent_id") == "c-1")
    assert reponse["body"] == "C'est corrigé." and reponse["version"] == 2
    # une seule consigne retenue : l'autre est déjà en mémoire
    assert [l["lesson"] for l in db.tables["agent_memories"]] == ["Toujours écrire CGI en majuscules"]
    job = next(j for j in db.tables["Jobs"] if j["job_id"].startswith("retour-11111111-"))
    assert job["revision"] == 1 and job["status"] == "review"
    rendu = faux["robot"].appels[-1]
    assert json.loads(rendu["subs"])[1]["text"] == "bienvenue chez CGI." and rendu["style"] == '{"client":"CGI"}'
    assert max(v["number"] for v in db.tables["video_versions"]) == 3
    assert all(c["resolved"] for c in db.tables["comments"] if c["id"] in ("c-ancien", "c-1"))
    assert db.tables["videos"][0]["regen_state"] == "done"


def test_regeneration_sans_commentaire_a_traiter(cfg, plateforme, faux, envois):
    db = plateforme
    db.tables["video_versions"][0]["subtitle_state"] = "done"
    db.tables["videos"][0]["regen_state"] = "pending"
    Moteur(cfg, db).plateforme()
    assert db.tables["videos"][0]["regen_state"] == "done" and faux["robot"].appels == []


def test_regeneration_quand_le_premier_sous_titrage_a_echoue(cfg, plateforme, faux, envois, capsys):
    """Cas vu en production : l'IA a échoué au 1er sous-titrage (v1 restée « taken », job en échec), puis un relecteur
    commente et clique « Régénérer ». Avant : rien ne se passait. Maintenant : sous-titrage complet avec les commentaires."""
    db = plateforme
    db.tables["video_versions"][0]["subtitle_state"] = "taken"
    db.tables["videos"][0].update(status="changes", regen_state="pending")
    db.tables["Jobs"] = [{"job_id": V1, "title": "Interview CGI", "client_code": "CGI", "status": "failed", "revision": 0,
                          "platform_video_id": VIDEO, "platform_version_id": V1, "dispatched_at": "2026-12-16"}]
    db.tables["comments"] = [{"id": "c-1", "video_id": VIDEO, "version": 1, "time_sec": 2.0, "body": "écrit le texte en rouge",
                              "resolved": False, "parent_id": None},
                             {"id": "c-2", "video_id": VIDEO, "version": 1, "body": "Ajoute une virgule après Bon",
                              "resolved": False, "parent_id": None}]
    assert Moteur(cfg, db).plateforme()["regenerations"] == 1
    tache = faux["agents"]["sous_titrer"][-1]
    assert tache["commentaires"] == "- (à 2.0 s) écrit le texte en rouge\n- (général) Ajoute une virgule après Bon"
    assert "## Commentaires des relecteurs (à appliquer dans ces sous-titres)" in agents.texte_sous_titrage(tache)
    v2 = [v for v in db.tables["video_versions"] if v["number"] == 2]
    assert len(v2) == 1 and v2[0]["subtitle_state"] == "done"
    assert all(c["resolved"] for c in db.tables["comments"])
    assert db.tables["videos"][0]["regen_state"] == "done" and db.tables["videos"][0]["status"] == "requires_validation"
    journal = capsys.readouterr().out
    assert "aucun sous-titrage réussi" in journal and "relance du sous-titrage complet de la v1" in journal
    assert "v2 publiée sur le site" in journal


def test_journal_montre_l_etape_qui_bloque(cfg, plateforme, faux, envois, capsys):
    db = plateforme

    def refus(cfg, client, tache):
        raise agents.ia.ErreurAcces("compte Mistral sans abonnement ni budget API — HTTP 402")
    faux["monkeypatch"].setattr(agents, "sous_titrer", refus)
    Moteur(cfg, db).plateforme()
    journal = capsys.readouterr().out
    assert "vidéo 11111111 · transcription (Groq whisper) · OK" in journal
    assert "agent sous-titrage (Mistral mistral-medium-latest) · ÉCHEC" in journal
    assert "sans abonnement ni budget API" in journal
    assert db.tables["pipeline_errors"][0]["step"] == "sous-titrage (agent)"


def test_commentaire_de_style_texte_en_rouge(cfg, plateforme, faux, envois):
    """« écrit le texte en rouge » : l'agent retours renvoie un style, la nouvelle version est rendue avec, sans
    perdre le reste du style."""
    db = plateforme
    db.tables["video_versions"][0]["subtitle_state"] = "done"
    db.tables["videos"][0].update(status="changes", regen_state="pending")
    style = {"client": "CGI", "couleurs": {"texte": "#FFFFFF", "mot_cle_accent": "#E31937"}, "police": {"taille_px": 64}}
    db.tables["Jobs"] = [{"job_id": V1, "title": "Interview CGI", "client_code": "CGI", "status": "review", "revision": 0,
                          "platform_video_id": VIDEO, "platform_version_id": V1, "dispatched_at": "2026-12-16",
                          "subs": json.dumps(SUBS), "style_json": json.dumps(style)}]
    db.tables["comments"] = [{"id": "c-1", "video_id": VIDEO, "version": 1, "body": "écrit le texte en rouge",
                              "resolved": False, "parent_id": None}]
    vu = {}

    def repondre(cfg, prompt):
        vu["prompt"] = prompt
        return {"reponses": [{"id": "c1", "reponse": "Texte passé en rouge."}], "retouches": [],
                "style": {"couleurs": {"texte": "#FF0000"}}}
    faux["monkeypatch"].setattr(agents, "repondre_commentaires", repondre)
    Moteur(cfg, db).plateforme()
    assert '## Style actuel' in vu["prompt"] and '"texte": "#FFFFFF"' in vu["prompt"]
    rendu = json.loads(faux["robot"].appels[-1]["style"])
    assert rendu["couleurs"] == {"texte": "#FF0000", "mot_cle_accent": "#E31937"} and rendu["police"] == {"taille_px": 64}
    assert max(v["number"] for v in db.tables["video_versions"]) == 2


def test_appliquer_le_style_tout_de_suite(cfg, plateforme, faux, envois):
    db = plateforme
    db.tables["video_versions"][0]["subtitle_state"] = "done"
    db.tables["videos"][0]["status"] = "requires_validation"
    db.tables["brands"][0].update(style={"style": {"couleurs": {"texte": "#000000"}}, "skill_md": ""},
                                  style_sync="update_pending")
    db.tables["Jobs"] = [{"job_id": V1, "title": "Interview CGI", "client_code": "CGI", "status": "review", "revision": 0,
                          "platform_video_id": VIDEO, "platform_version_id": V1, "dispatched_at": "2026-12-16",
                          "subs": json.dumps(SUBS), "style_json": "{}"}]
    faits = Moteur(cfg, db).plateforme()
    assert faits["styles"] == 1
    cgi = next(c for c in db.tables["Clients"] if c["code"] == "CGI")
    assert cgi["style"]["couleurs"] == {"texte": "#000000", "mot_cle_accent": "#E31937"}
    assert db.tables["brands"][0]["style_sync"] == "done"
    rendu = faux["robot"].appels[-1]
    assert rendu["job_id"].startswith("style-11111111-") and rendu["revision"] == 1
    assert json.loads(rendu["style"])["couleurs"]["texte"] == "#000000"
    assert db.tables["videos"][0]["status"] == "requires_validation"
    assert max(v["number"] for v in db.tables["video_versions"]) == 2


def test_fichier_pas_encore_envoye(cfg, plateforme, faux, envois):
    """Le moteur passe pendant que le site envoie encore le fichier : la version attend, sans alerte."""
    db = plateforme

    def signer(bucket, chemin, duree=604800):
        raise moteur.ErreurSupabase("Object not found")
    db.signer = signer
    assert Moteur(cfg, db).plateforme()["versions"] == 0
    assert db.tables["video_versions"][0]["subtitle_state"] == "pending"
    assert "pipeline_errors" not in db.tables and faux["robot"].appels == []


def test_lien_de_la_marque_inconnue(cfg, plateforme, faux, monkeypatch):
    html = []
    monkeypatch.setattr(courriels, "envoyer", lambda cfg, a, sujet, h: html.append(h) or True)
    plateforme.tables["brands"][0]["name"] = "Inconnue"
    plateforme.tables["videos"][0]["title"] = "Interview"
    Moteur(cfg, plateforme).plateforme()
    jeton = plateforme.tables["decisions_marque"][0]["jeton"]
    assert f'href="https://oncue.test/marque/{jeton}"' in html[0]


def test_alertes_en_file(cfg, db, envois):
    """« Oncue – Alertes d'échec » : la base met l'alerte en file, le moteur envoie un e-mail par destinataire."""
    corps = {"notification": {"kind": "echec_sous_titres", "video_id": VIDEO},
             "infos": {"video": "Interview CGI", "client": "CGI", "agence": "Capt Production"},
             "destinataires": [{"email": "founder@agence.fr", "nom": "Brou", "role": "founder"},
                               {"email": "monteur@agence.fr", "nom": "", "role": "monteur"}]}
    db.tables["alertes_courriel"] = [{"id": "a1", "corps": corps, "envoye_at": None},
                                     {"id": "a0", "corps": {}, "envoye_at": "2026-12-16T00:00:00"}]
    m = Moteur(cfg, db)
    assert m.envoyer_alertes() == 1
    assert envois == [("founder@agence.fr", "Échec : Interview CGI"), ("monteur@agence.fr", "Échec : Interview CGI")]
    assert db.tables["alertes_courriel"][0]["envoye_at"] and db.tables["alertes_courriel"][0]["erreur"] is None
    assert m.envoyer_alertes() == 0       # rien n'est envoyé deux fois


def test_alerte_comptes_de_demo_vers_secours(cfg, db, envois):
    db.tables["alertes_courriel"] = [{"id": "a1", "envoye_at": None, "corps": {
        "notification": {"kind": "echec_version", "video_id": VIDEO}, "infos": {"video": "Démo"},
        "destinataires": [{"email": "demo-founder@oncue.test", "role": "founder"}]}}]
    Moteur(cfg, db).envoyer_alertes()
    assert envois == [("secours@oncue.test", "Échec : Démo")]


def test_echec_signale_sans_email_direct(cfg, plateforme, faux, envois):
    """L'échec est seulement journalisé : c'est la base qui crée l'alerte et met l'e-mail en file."""
    faux["robot"].echec = "transcription"
    Moteur(cfg, plateforme).plateforme()
    assert plateforme.tables["pipeline_errors"][0]["source"] == "robot"
    assert not any(s.startswith("Échec :") for _, s in envois)     # pas d'e-mail d'alerte envoyé en direct


def test_relance_au_style_du_client(cfg, plateforme, faux, envois, monkeypatch):
    """Bouton « Relancer » sans commentaire : demande dans rerender_requests, traitée par « Appliquer le style »."""
    db = plateforme
    db.tables["video_versions"][0]["subtitle_state"] = "done"
    db.tables["rerender_requests"] = [{"id": "r1", "video_id": VIDEO, "state": "pending", "created_at": "1"}]
    vu = []
    monkeypatch.setattr(Moteur, "appliquer_style", lambda self, brand, video=None: vu.append((brand, video)) or 1)
    assert Moteur(cfg, db).plateforme()["relances"] == 1
    assert vu == [(MARQUE, VIDEO)] and db.tables["rerender_requests"][0]["state"] == "done"


def test_relance_en_echec(cfg, plateforme, faux, envois, monkeypatch):
    db = plateforme
    db.tables["video_versions"][0]["subtitle_state"] = "done"
    db.tables["rerender_requests"] = [{"id": "r1", "video_id": VIDEO, "state": "pending", "created_at": "1"}]

    def casse(self, brand, video=None):
        raise RuntimeError("robot indisponible")
    monkeypatch.setattr(Moteur, "appliquer_style", casse)
    Moteur(cfg, db).plateforme()
    assert db.tables["rerender_requests"][0]["state"] == "failed"
    assert db.tables["pipeline_errors"][0]["source"] == "moteur" and db.tables["pipeline_errors"][0]["video_id"] == VIDEO
