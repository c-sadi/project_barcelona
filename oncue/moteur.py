"""Le moteur : même enchaînement que le workflow n8n principal (« Devpost-Workflow ») et que
« Appliquer le style tout de suite », exécuté d'une traite dans un passage GitHub Actions.

Correspondance avec n8n :
- traiter_version      ← Lire la version à traiter … Créer le job, Lancer le runner GitHub
- _apres_transcription ← Transcription prête : Lire le client, Préparer la tâche, leçons, Agent sous-titrage
- rendre_et_controler  ← Lancer le rendu, Rendu prêt, Agent contrôle qualité, Décision du contrôle
- publier              ← Rendu approuvé … Ajouter la version, Statut « requiert validation », Prévenir : vidéo prête
- echec_robot          ← Échec du runner : Passer le job en échec, Alerte, Signaler l'échec à Oncue, Libérer
- delai                ← Attendre 5 min, Bloqué ?, Diagnostiquer le blocage, Marquer l'échec (délai)
- traiter_retours      ← Lire les vidéos à modifier … Agent retours, Répondre aux commentaires, Lancer le rendu (retours)
- appliquer_style      ← workflow « Oncue – Appliquer le style tout de suite »
"""
import json
import re
import shutil
import time
from datetime import datetime, timezone

from . import agents, courriels, robot, styles
from .supa import ErreurSupabase, Supabase, telecharger
from .textes import corriger_sous_titres, js_fixe, json_js

UUID = re.compile(r"^[0-9a-f-]{36}$", re.I)
REPONSE_PAR_DEFAUT = "Bien reçu. Ce commentaire n’a pas pu être traité automatiquement : un relecteur humain doit le regarder."


def maintenant():
    return datetime.now(timezone.utc).isoformat()


def eq(v):
    return f"eq.{v}"


class Moteur:
    def __init__(self, cfg, db=None):
        self.cfg = cfg
        self.db = db or Supabase(cfg.supabase_url, cfg.supabase_cle)
        self.phase = ""

    # ======================================================================= utilitaires
    def _job(self, job_id):
        return self.db.premier("Jobs", {"job_id": eq(job_id)}) or {}

    def _maj_job(self, job_id, **valeurs):
        self.db.modifier("Jobs", {"job_id": eq(job_id)}, valeurs)

    def _liberer_regeneration(self, video_id):
        if video_id:
            self.db.modifier("videos", {"id": eq(video_id)}, {"regen_state": "done"})

    def _dossier(self, job_id):
        d = self.cfg.dossier_travail / re.sub(r"[^A-Za-z0-9_.-]", "_", str(job_id))
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _contexte(self, video_id, code):
        """agent_context() : glossaire et consignes de la marque (page Agents IA). Erreur → contexte vide."""
        try:
            return self.db.rpc("agent_context", {"p_video": video_id if video_id and UUID.match(str(video_id)) else None,
                                                 "p_code": code or None}) or {}
        except ErreurSupabase as e:
            print("agent_context indisponible :", e)
            return {}

    def _lecons(self, agent, client_code, limite):
        lignes = self.db.lire("agent_lecons", {"agent": eq(agent)}, limite=12, ordre="created_at.desc")
        lignes = [r for r in lignes if r.get("lecon") and (not r.get("client") or r["client"] == client_code)]
        return "\n".join("- " + str(r["lecon"]).strip() for r in lignes)[:limite]

    def signaler(self, video_id, step, message, link="", source="robot", workflow="Devpost-Workflow"):
        """« Signaler l'échec à Oncue » : journal des erreurs (pipeline_errors). La base crée l'alerte de la cloche
        et met l'e-mail en file (public.alertes_courriel) ; envoyer_alertes() l'expédie."""
        try:
            self.db.inserer("pipeline_errors", {"video_id": video_id or None, "source": source, "workflow": workflow,
                                                "step": step, "message": str(message)[:1000], "link": link or ""})
        except ErreurSupabase as e:
            print("Journal des erreurs indisponible :", e)

    def envoyer_alertes(self, maximum=50):
        """« Oncue – Alertes d'échec » : un e-mail par destinataire pour chaque alerte en file
        (mêmes données que le webhook n8n : notification, infos, destinataires)."""
        envoyees = 0
        for a in self.db.lire("alertes_courriel", {"envoye_at": "is.null"}, limite=maximum, ordre="created_at.asc"):
            try:
                courriels.alertes_echec(self.cfg, a.get("corps") or {})
                self.db.modifier("alertes_courriel", {"id": eq(a["id"])}, {"envoye_at": maintenant(), "erreur": None})
                envoyees += 1
            except Exception as e:
                self.db.modifier("alertes_courriel", {"id": eq(a["id"])},
                                 {"envoye_at": maintenant(), "erreur": f"{type(e).__name__} : {e}"[:500]})
        return envoyees

    # ======================================================================= tour de la plateforme
    def plateforme(self, maximum=10):
        """« Vérifier la plateforme » / « Événement plateforme » : versions à sous-titrer puis vidéos à régénérer."""
        faits = {"styles": 0, "relances": 0, "versions": 0, "regenerations": 0}
        # Styles enregistrés sur le site et pas encore appliqués (si le lancement « style » a été remplacé par un autre).
        for marque in self.db.lire("brands", {"style_sync": "eq.update_pending"}, colonnes="id"):
            try:
                self.appliquer_style(marque["id"])
                faits["styles"] += 1
            except Exception as e:
                print("Style non appliqué :", e)
                self.signaler(None, "style", f"{type(e).__name__} : {e}", self.cfg.url_lancement, source="moteur")
        # « Relancer » d'une alerte sans commentaire : nouveau rendu au style du client (rerender_requests).
        for demande in self.db.lire("rerender_requests", {"state": "eq.pending"}, limite=maximum, ordre="created_at.asc"):
            if not self.db.modifier("rerender_requests", {"id": eq(demande["id"]), "state": "eq.pending"},
                                    {"state": "taken"}):
                continue
            try:
                video = self.db.premier("videos", {"id": eq(demande["video_id"])})
                if video:
                    self.appliquer_style(video["brand_id"], demande["video_id"])
                self.db.modifier("rerender_requests", {"id": eq(demande["id"])}, {"state": "done"})
                faits["relances"] += 1
            except Exception as e:
                print("Relance non traitée :", e)
                self.db.modifier("rerender_requests", {"id": eq(demande["id"])}, {"state": "failed"})
                self.signaler(demande["video_id"], "relance", f"{type(e).__name__} : {e}", self.cfg.url_lancement,
                              source="moteur")
        vues = set()
        for _ in range(maximum):
            attente = self.db.lire("video_versions", {"subtitle_state": "eq.pending"}, limite=maximum + len(vues),
                                   ordre="created_at.asc")
            v = next((x for x in attente if x["id"] not in vues), None)
            if not v:
                break
            vues.add(v["id"])
            if not self._fichier_envoye(v):
                print(f"Version {v['id']} : fichier pas encore envoyé, elle sera traitée au prochain passage")
                continue
            self.traiter_version(v)
            faits["versions"] += 1
        for _ in range(maximum):
            video = self.db.premier("videos", {"regen_state": "eq.pending"}, ordre="updated_at.asc")
            if not video:
                break
            self.traiter_retours(video)
            faits["regenerations"] += 1
        return faits

    def _fichier_envoye(self, version):
        """Le site crée la version avant d'envoyer le fichier : on n'y touche pas tant que le fichier n'est pas là."""
        try:
            self.db.signer("videos", version["storage_path"], 60)
            return True
        except ErreurSupabase:
            return False

    # ======================================================================= nouvelle version → sous-titrage
    def traiter_version(self, version):
        # Réserver la version (sans doublon si deux passages tournent en même temps).
        if not self.db.modifier("video_versions", {"id": eq(version["id"]), "subtitle_state": "eq.pending"},
                                {"subtitle_state": "taken"}):
            return
        video = self.db.premier("videos", {"id": eq(version["video_id"])}) or {}
        try:
            marque = self.db.premier("brands", {"id": eq(video.get("brand_id"))}) or {}
            src = {"file_id": version["id"], "title": video.get("title"), "client_code": str(marque.get("name") or "").upper(),
                   "marque": marque.get("name"), "video_id": version["video_id"],
                   "video_url": self.db.signer("videos", version["storage_path"])}
            # Style à copier ? (marque créée avec un style sur la plateforme)
            if marque.get("style_sync") == "pending":
                try:
                    self.db.inserer("Clients", styles.client_depuis_marque(marque))
                except ErreurSupabase as e:
                    print("Client robot non créé (déjà présent ?) :", e)
                self.db.modifier("brands", {"id": eq(marque["id"])}, {"style_sync": "done"})
            clients = self.db.lire("Clients", {"actif": "is.true"})
            client = styles.trouver_dans_titre(clients, src["marque"], src["title"])
            if client.get("code") and not client.get("inconnu"):
                code, email = client["code"], client.get("email") or ""
            else:
                choix = self.marque_inconnue(src, video, clients)
                if not choix:
                    return
                code, email = choix
        except Exception as e:      # la version reste « taken » : le bouton « Relancer » de la cloche la remet en file
            print("Préparation impossible :", e)
            self.signaler(version["video_id"], "préparation", f"{type(e).__name__} : {e}", self.cfg.url_lancement,
                          source="moteur")
            return
        job = {"job_id": src["file_id"], "drive_file_id": src["file_id"], "title": src["title"], "client_code": code,
               "client_email": email, "status": "dispatched", "revision": 0, "dispatched_at": maintenant(),
               "etape": None, "video_url": src["video_url"], "platform_video_id": src["video_id"],
               "platform_version_id": src["file_id"], "subs": None, "style_json": None}
        self.db.inserer("Jobs", job, conflit="job_id")     # « Relancer » retraite la même version
        self._executer(job, lambda video_local: self._sous_titrer(job, video_local))

    def marque_inconnue(self, src, video, clients):
        """Marque sans style : l'équipe choisit via le lien reçu par e-mail (remplace le formulaire Gmail de n8n :
        continuer avec le style par défaut, créer le style, arrêter). Renvoie (code, email) pour continuer,
        ou None (en attente de réponse ou génération arrêtée)."""
        decision = self.db.premier("decisions_marque", {"video_id": eq(src["video_id"])})
        if not decision or not decision.get("action"):
            self.db.modifier("video_versions", {"id": eq(src["file_id"])}, {"subtitle_state": "attente_marque"})
            if not decision:
                decision = self.db.inserer("decisions_marque", {"video_id": src["video_id"], "version_id": src["file_id"],
                                                                "marque": src["marque"]})[0]
                courriels.marque_inconnue(self.cfg, src["title"], src["marque"], decision["jeton"])
            return None
        if decision["action"] == "arreter":                        # « Génération arrêtée »
            self.db.modifier("video_versions", {"id": eq(src["file_id"])}, {"subtitle_state": "arrete"})
            return None
        if decision["action"] == "creer":                          # « Préparer le style du client » + « Créer le client »
            ligne = styles.client_depuis_decision(clients, decision)
            self.db.inserer("Clients", ligne)
            return ligne["code"], ""
        return "default", ""                                       # « Style par défaut retenu »

    def _executer(self, job, travail):
        """Télécharge la vidéo d'origine puis enchaîne les phases ; transforme blocage et plantage en échec signalé."""
        self.phase = "téléchargement"
        try:
            dossier = self._dossier(job["job_id"])
            video_local = telecharger(job["video_url"], dossier / "video.mp4")
            travail(video_local)
        except robot.DelaiDepasse as e:
            self.delai(job, e)
        except Exception as e:
            print(f"Échec du job {job['job_id']} :", e)
            self.echec_robot({"status": "error", "phase": self.phase or "robot", "job_id": job["job_id"],
                              "attempt": "1", "title": job.get("title"), "errors": f"{type(e).__name__} : {e}",
                              "run_url": self.cfg.url_lancement})

    def _sous_titrer(self, job, video_local):
        self.phase = "transcription"
        self._maj_job(job["job_id"], etape="transcription")
        retour = robot.lancer(self.cfg, "transcription", video_local, video_local.parent / "out", job["title"],
                              job["client_code"], job["job_id"], 0, 1)
        if retour["status"] != "success":
            return self.echec_robot(retour)
        self._maj_job(job["job_id"], etape="transcription-ok")
        etat = self._job(job["job_id"])
        if etat.get("status") == "failed":                          # « Job arrêté ? (transcription) »
            return None
        # « Lire le client » (code exact, insensible à la casse) ; repli sur le style par défaut.
        client = (self.db.premier("Clients", {"code": f"ilike.{job['client_code']}"})
                  or self.db.premier("Clients", {"code": "eq.default"}) or {})
        tache = self.preparer_tache(retour, etat, client)
        ctx = self._contexte(etat.get("platform_video_id"), tache["client_code"])
        tache = self.compiler_lecons(tache, self._lecons("sous-titrage", tache["client_code"], 10 ** 9), ctx)
        self.phase = "sous-titrage (agent)"
        sortie = agents.sous_titrer(self.cfg, client, tache)
        try:
            corriger_sous_titres(sortie.get("subs"))                 # « Corriger la typographie »
        except Exception:
            pass
        style = {**(json.loads(tache["style"] or "{}")), **(sortie.get("style") or {})}
        return self.rendre_et_controler(etat, video_local, json_js(sortie["subs"]), json_js(style), 1)

    @staticmethod
    def preparer_tache(retour, etat, client):
        mots = ""
        brut = retour.get("mots")
        if brut:
            try:
                m = json.loads(brut) if isinstance(brut, str) else brut
                mots = " ".join(f"{w['word']}|{js_fixe(w['start'], 2)}|{js_fixe(w['end'], 2)}" for w in m)
            except (ValueError, TypeError, KeyError):
                mots = str(brut)
        return {"job_id": retour.get("job_id"), "tache": "transcription", "title": etat.get("title"),
                "drive_file_id": etat.get("drive_file_id"), "client_code": client.get("code"),
                "revision": str(etat.get("revision") or 0), "skill_md": client.get("skill_md") or "",
                "style": json_js(client.get("style") or {}), "glossaire": json_js(client.get("glossaire") or []),
                "mots": mots, "subs_precedents": retour.get("subs") or "", "commentaires": ""}

    @staticmethod
    def compiler_lecons(base, lecons_passees, ctx):
        consignes = ["- " + l.strip() for l in (ctx.get("lecons") or []) if isinstance(l, str) and l.strip()]
        lecons = "\n".join(consignes + ([lecons_passees] if lecons_passees else []))[:3000]
        try:
            glossaire = json.loads(base.get("glossaire") or "[]")
        except ValueError:
            glossaire = []
        if not isinstance(glossaire, list):
            glossaire = []
        vus = {str((g or {}).get("ecrire") or "").strip().lower() for g in glossaire if isinstance(g, dict)}
        for g in ctx.get("glossaire") or []:
            k = str((g or {}).get("ecrire") or "").strip().lower()
            if k and k not in vus:
                vus.add(k)
                glossaire.append({"ecrire": g["ecrire"], "note": g.get("note") or ""})
        return {**base, "glossaire": json_js(glossaire), "lecons": lecons}

    # ======================================================================= rendu + contrôle qualité
    def rendre_et_controler(self, job, video_local, subs, style, tentative):
        self.phase = "render"
        self._maj_job(job["job_id"], etape="render-1" if tentative == 1 else "render-2")
        retour = robot.lancer(self.cfg, "render", video_local, video_local.parent / f"rendu-{tentative}", job.get("title"),
                              job.get("client_code"), job["job_id"], job.get("revision") or 0, tentative, subs, style)
        if retour["status"] != "success":
            return self.echec_robot(retour)
        self._maj_job(job["job_id"], etape="render-ok")
        etat = self._job(job["job_id"])
        if etat.get("status") == "failed":                          # « Job arrêté ? (rendu) »
            return None
        self.phase = "contrôle qualité"
        lecons = self._lecons("controle", retour.get("client_code"), 1500)
        sortie = agents.controler(self.cfg, retour, retour.get("captures") or [], lecons)
        decision, essai = sortie.get("decision"), int(retour.get("attempt") or 1)
        if decision == "refaire" and essai < 2:                     # « À refaire (1 reprise) »
            problemes = [p for p in (sortie.get("problemes") or []) if p]
            if problemes:                                           # « Retenir les erreurs du contrôle »
                self.db.inserer("agent_lecons", [{"agent": "sous-titrage", "client": retour.get("client_code") or "",
                                                  "lecon": str(p)[:300], "source": "contrôle qualité"} for p in problemes])
            nouveaux = sortie.get("subs") if isinstance(sortie.get("subs"), list) and sortie["subs"] else None
            if nouveaux:
                corriger_sous_titres(nouveaux)
                subs2 = json_js(nouveaux)
            else:
                try:
                    subs2 = json_js(corriger_sous_titres(json.loads(retour["subs"])))
                except (ValueError, TypeError):
                    subs2 = retour["subs"]
            style2 = json_js({**(json.loads(retour.get("style") or "{}")), **(sortie.get("style") or {})})
            return self.rendre_et_controler(etat, video_local, subs2, style2, essai + 1)
        return self.publier(retour, etat)                           # « Validé » (ou contrôle indisponible)

    def publier(self, retour, job):
        """Rendu approuvé : nouvelle version sur la plateforme, statut « Requiert validation », e-mail."""
        self.phase = "publication"
        self._maj_job(job["job_id"], status="review", subs=retour.get("subs") or "", style_json=retour.get("style") or "")
        video_id = job["platform_video_id"]
        versions = self.db.lire("video_versions", {"video_id": eq(video_id)})
        n = max([int(v.get("number") or 0) for v in versions] + [0]) + 1
        orig = next((v for v in versions if v["id"] == job.get("platform_version_id")), versions[0] if versions else {})
        chemin = f"{video_id}/v{n}-sous-titree-{int(time.time() * 1000)}.mp4"
        self.db.deposer("videos", chemin, retour["mp4"], "video/mp4")
        self.db.inserer("video_versions", {"video_id": video_id, "number": n, "storage_path": chemin,
                                           "duration": orig.get("duration"), "width": orig.get("width"),
                                           "height": orig.get("height"), "note": "Sous-titrée automatiquement",
                                           "subtitle_state": "done"})
        self.db.modifier("comments", {"video_id": eq(video_id), "version": f"lt.{n}", "resolved": "is.false"},
                         {"resolved": True})
        self.db.modifier("videos", {"id": eq(video_id)}, {"status": "requires_validation", "regen_state": "done"})
        courriels.video_prete(self.cfg, retour, job, n, orig.get("duration"))
        return n

    # ======================================================================= échecs
    def echec_robot(self, retour):
        etat = self._job(retour.get("job_id"))
        if etat.get("etape") == "echec-delai":                      # « Déjà alerté ? »
            return None
        self._maj_job(retour["job_id"], status="failed")
        courriels.rendu_en_echec(self.cfg, retour, etat)
        etape = "contrôle qualité (rendu refusé)" if retour.get("status") == "success" else (retour.get("phase") or "robot")
        self.signaler(etat.get("platform_video_id"), etape,
                      retour.get("errors") or "Le robot a signalé un échec sans détail", retour.get("run_url") or "")
        self._liberer_regeneration(etat.get("platform_video_id"))
        return None

    def delai(self, job, erreur):
        etat = self._job(job["job_id"]) or job
        courriels.blocage(self.cfg, etat, erreur.phase, erreur.minutes)
        self._maj_job(job["job_id"], status="failed", etape="echec-delai")
        self._liberer_regeneration(etat.get("platform_video_id"))
        self.signaler(etat.get("platform_video_id"), erreur.phase, f"Bloqué plus de {erreur.minutes} minutes",
                      self.cfg.url_lancement)

    # ======================================================================= régénération après commentaires
    def traiter_retours(self, video):
        if not self.db.modifier("videos", {"id": eq(video["id"]), "regen_state": "eq.pending"}, {"regen_state": "taken"}):
            return
        self.phase = "retours"
        try:
            commentaires = self.db.lire("comments", {"video_id": eq(video["id"])})
            jobs = self.db.lire("Jobs", {"platform_video_id": eq(video["id"])})
            ctx = self._contexte(video["id"], None)
            d = self.preparer_dossier(video, commentaires, jobs, ctx)
            if d.get("rien"):                                       # « Libérer la régénération (dossier vide) »
                return self._liberer_regeneration(video["id"])
            self.phase = "retours (agent)"
            sortie = agents.repondre_commentaires(self.cfg, d["prompt"])
            lignes, change, nouveaux, job_id = self.appliquer_retouches(d, sortie)
            self.db.inserer("comments", [{k: l[k] for k in ("video_id", "version", "parent_id", "body")} for l in lignes])
            try:
                consignes = self.consignes_apprises(d, sortie)
                if consignes:
                    self.db.inserer("agent_memories", consignes)
            except ErreurSupabase as e:
                print("Consignes non retenues :", e)
            if not change:                                          # « Libérer la régénération (sans retouche) »
                return self._liberer_regeneration(video["id"])
            orig = self.db.premier("video_versions", {"id": eq(d["job"]["platform_version_id"])})
            job = {"job_id": job_id, "drive_file_id": None, "title": d["job"].get("title"),
                   "client_code": d["job"].get("client_code"), "client_email": None, "status": "dispatched",
                   "revision": int(d["job"].get("revision") or 0) + 1, "dispatched_at": maintenant(), "etape": "render-1",
                   "video_url": self.db.signer("videos", orig["storage_path"]), "platform_video_id": d["video_id"],
                   "platform_version_id": d["job"]["platform_version_id"], "subs": nouveaux,
                   "style_json": d["job"].get("style_json")}
            self.db.inserer("Jobs", job)
        except Exception as e:
            print("Retours impossibles :", e)
            self._liberer_regeneration(video["id"])
            self.signaler(video["id"], self.phase or "retours", f"{type(e).__name__} : {e}", self.cfg.url_lancement,
                          source="moteur")
            return
        self._executer(job, lambda video_local: self.rendre_et_controler(job, video_local, nouveaux, job["style_json"], 1))

    @staticmethod
    def preparer_dossier(video, tous, jobs, ctx):
        """« Préparer le dossier des retours » : sous-titres du dernier rendu validé + commentaires pas encore traités."""
        rien = {"rien": True, "video_id": video["id"]}
        tous = [c for c in tous if c and c.get("id")]
        jobs = [j for j in jobs if j and j.get("status") in ("review", "approved") and j.get("subs") and j.get("style_json")]
        glo = [g for g in (ctx.get("glossaire") or []) if g and g.get("ecrire")]
        memo = [l for l in (ctx.get("lecons") or []) if isinstance(l, str) and l.strip()]
        if not jobs:
            return rien
        jobs.sort(key=lambda j: str(j.get("dispatched_at") or j.get("created_at") or ""), reverse=True)
        job = jobs[0]
        derniere = max([int(c.get("version") or 0) for c in tous] + [0])
        repondus = {c["parent_id"] for c in tous if c.get("parent_id")}
        a_traiter = [c for c in tous if not c.get("parent_id") and not c.get("resolved")
                     and int(c.get("version") or 0) == derniere and c["id"] not in repondus]
        if not a_traiter:
            return rien
        try:
            subs = json.loads(job["subs"])
        except ValueError:
            return rien
        if not isinstance(subs, list) or not subs:
            return rien

        def ligne(i, s):
            t = f"#{i} {js_fixe(s.get('start'), 1)}-{js_fixe(s.get('end'), 1)} " + str(s.get("text")).replace("\n", " / ")
            if isinstance(s.get("highlight"), list) and s["highlight"]:
                t += " <" + ",".join(map(str, s["highlight"])) + ">"
            if isinstance(s.get("accent"), list) and s["accent"]:
                t += " ~" + ",".join(map(str, s["accent"])) + "~"
            return t

        def proche(t):
            if t is None:
                return -1
            meilleur, d = 0, 1e9
            for i, s in enumerate(subs):
                debut, fin = float(s.get("start") or 0), float(s.get("end") or 0)
                x = debut - t if t < debut else (t - fin if t > fin else 0)
                if x < d:
                    d, meilleur = x, i
            return meilleur

        carte, textes = {}, []
        for k, c in enumerate(a_traiter):
            ident = f"c{k + 1}"
            carte[ident] = {"id": c["id"], "version": c.get("version")}
            t = None if c.get("time_sec") is None else float(c["time_sec"])
            textes.append(ident + (" (général)" if t is None else f" à {js_fixe(t, 1)} s (sous-titre #{proche(t)})")
                          + " : " + str(c.get("body"))[:400])
        prompt = (f"Vidéo : {job.get('title') or video.get('title')}\n\n"
                  "## Sous-titres actuels (#numéro début-fin texte <mot blanc> ~mot accentué~)\n"
                  + "\n".join(ligne(i, s) for i, s in enumerate(subs)) + "\n\n## Commentaires à traiter\n" + "\n".join(textes))
        if glo:
            prompt += "\n\n## Glossaire de la marque (écrire exactement ainsi)\n" + "; ".join(
                g["ecrire"] + (f" ({g['note']})" if g.get("note") else "") for g in glo)
        if memo:
            prompt += "\n\n## Consignes déjà en mémoire (à respecter, ne pas les reproposer)\n" + "\n".join("- " + l.strip() for l in memo)
        memoire = {"organization_id": ctx.get("organization_id") or None, "brand_id": ctx.get("brand_id") or None,
                   "connues": memo}
        return {"video_id": video["id"], "job": job, "subs_json": json_js(subs), "carte": carte,
                "prompt": prompt, "memoire": memoire}

    @staticmethod
    def appliquer_retouches(d, sortie):
        """« Appliquer les retouches » : (réponses aux commentaires, changé ?, nouveaux sous-titres, id du nouveau job)."""
        subs = json.loads(d["subs_json"])
        change = False
        for r in sortie.get("retouches") or []:
            i = r.get("index")
            s = subs[i] if isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(subs) else None
            if not s:
                continue
            if isinstance(r.get("texte"), str) and r["texte"].strip():
                s["text"] = r["texte"].strip()
                for k in ("highlight", "accent"):
                    if isinstance(s.get(k), list):
                        s[k] = [w for w in s[k] if isinstance(w, str) and w in s["text"]]
                if isinstance(s.get("impact"), list):
                    s["impact"] = [x for x in s["impact"] if x and isinstance(x.get("texte"), str) and x["texte"] in s["text"]]
                change = True
            nombre = (int, float)
            if (isinstance(r.get("debut"), nombre) and isinstance(r.get("fin"), nombre)
                    and not isinstance(r.get("debut"), bool) and r["fin"] > r["debut"]):
                s["start"], s["end"] = r["debut"], r["fin"]
                change = True
        par_id = {r["id"]: str(r["reponse"])[:600] for r in (sortie.get("reponses") or []) if r and r.get("id") and r.get("reponse")}
        job_id = f"retour-{str(d['video_id'])[:8]}-{int(time.time() * 1000)}"
        corriger_sous_titres(subs)
        nouveaux = json_js(subs)
        lignes = [{"video_id": d["video_id"], "version": c["version"], "parent_id": c["id"],
                   "body": par_id.get(ident) or REPONSE_PAR_DEFAUT} for ident, c in d["carte"].items()]
        return lignes, change, nouveaux, job_id

    @staticmethod
    def consignes_apprises(d, sortie):
        """« Préparer les consignes apprises » : au plus 2 leçons durables, jamais une consigne déjà en mémoire."""
        m = d.get("memoire") or {}
        if not m.get("organization_id"):
            return []
        connues = {str(l).strip().lower() for l in (m.get("connues") or [])}
        sortie_lignes = []
        for l in (sortie.get("lecons") if isinstance(sortie.get("lecons"), list) else [])[:2]:
            texte = re.sub(r"\s+", " ", str((l or {}).get("consigne") or "").strip())[:300]
            if len(texte) < 3 or texte.lower() in connues:
                continue
            connues.add(texte.lower())
            c = (d.get("carte") or {}).get((l or {}).get("id")) if l else None
            sortie_lignes.append({"organization_id": m["organization_id"], "brand_id": m.get("brand_id"), "lesson": texte,
                                  "source": "commentaire", "comment_id": c["id"] if c else None,
                                  "video_id": d.get("video_id") or None})
        return sortie_lignes

    # ======================================================================= styles
    def appliquer_style(self, brand_id, video_id=None):
        """« Oncue – Appliquer le style tout de suite » : recopie le style chez le robot et re-rend les vidéos."""
        marque = self.db.premier("brands", {"id": eq(brand_id)})
        if not marque:
            return 0
        clients = self.db.lire("Clients", {"actif": "is.true"})
        prep = styles.style_pour_marque(marque, clients)
        if not prep:
            return 0
        code, style = prep
        self.db.modifier("Clients", {"code": eq(code)}, {"style": style})
        self.db.modifier("brands", {"id": eq(brand_id)}, {"style_sync": "done"})
        videos = self.db.lire("videos", {"brand_id": eq(brand_id)})
        ids = ",".join(v["id"] for v in videos)
        versions = self.db.lire("video_versions", {"video_id": f"in.({ids})"}) if ids else []
        ouverts = self.db.lire("comments", {"resolved": "is.false", **({"video_id": f"in.({ids})"} if ids else {})})
        jobs = self.db.lire("Jobs", {"client_code": eq(code)})
        choix = styles.videos_a_rerendre(videos, versions, ouverts, jobs, code, style, seule=video_id)
        for c in choix:
            self.db.modifier("videos", {"id": eq(c["video_id"])}, {"regen_state": "taken"})
            job = {"job_id": c["job_id"], "title": c["title"], "client_code": c["client_code"], "status": "dispatched",
                   "revision": c["revision"], "dispatched_at": maintenant(), "etape": "render-1",
                   "video_url": self.db.signer("videos", c["storage_path"]), "platform_video_id": c["video_id"],
                   "platform_version_id": c["platform_version_id"], "subs": c["subs"], "style_json": c["style"]}
            self.db.inserer("Jobs", job)
            self._executer(job, lambda video_local, job=job: self.rendre_et_controler(job, video_local, job["subs"],
                                                                                    job["style_json"], 1))
        return len(choix)

