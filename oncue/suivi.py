"""« Où ça bloque ? » : l'historique d'une vidéo, lu dans la base (versions, jobs du robot, commentaires,
erreurs), dans l'ordre du temps, avec un diagnostic en clair. Lecture seule : ne modifie rien.

    python -m oncue suivi                 les 5 vidéos modifiées en dernier
    python -m oncue suivi --video ab92377b
"""
from datetime import datetime

ETATS_VERSION = {
    "pending": "en file pour le sous-titrage",
    "taken": "prise par le robot (si ça dure : le sous-titrage a échoué, voir les erreurs)",
    "done": "version sous-titrée par le robot",
    "attente_marque": "en pause : marque sans style, l'équipe doit choisir (e-mail)",
    "arrete": "génération arrêtée par l'équipe",
    None: "envoyée sans sous-titrage automatique",
}


def _heure(t):
    try:
        return datetime.fromisoformat(str(t).replace("Z", "+00:00")).astimezone().strftime("%d/%m %H:%M:%S")
    except ValueError:
        return str(t)[:19]


def _trouver(db, debut):
    if len(debut) == 36:
        return db.premier("videos", {"id": f"eq.{debut}"})
    for v in db.lire("videos", ordre="updated_at.desc", limite=500, colonnes="id"):
        if v["id"].startswith(debut):
            return db.premier("videos", {"id": f"eq.{v['id']}"})
    return None


def diagnostic(video, versions, jobs, erreurs):
    if video.get("regen_state") == "pending":
        return "Régénération en file : le robot n'a pas encore démarré (GitHub Actions, ou relance auto sous 2 min)."
    if video.get("regen_state") == "taken":
        return "Régénération en cours chez le robot."
    if any(v.get("subtitle_state") == "pending" for v in versions):
        return "Sous-titrage en file : le robot n'a pas encore démarré."
    if not any(v.get("subtitle_state") == "done" for v in versions):
        if erreurs:
            return "Aucune version sous-titrée : la dernière erreur ci-dessus explique pourquoi."
        if any(v.get("subtitle_state") == "taken" for v in versions):
            return "Le robot a pris la version mais n'a rien publié : regardez le journal GitHub Actions."
        return "Aucun sous-titrage demandé pour cette vidéo."
    return "Dernière version sous-titrée publiée."


def afficher(db, video_debut=None, nombre=5):
    videos = [_trouver(db, video_debut)] if video_debut else db.lire("videos", ordre="updated_at.desc", limite=nombre)
    videos = [v for v in videos if v]
    if not videos:
        print("Aucune vidéo trouvée.")
        return 1
    for video in videos:
        vid = video["id"]
        versions = db.lire("video_versions", {"video_id": f"eq.{vid}"}, ordre="number.asc")
        jobs = db.lire("Jobs", {"platform_video_id": f"eq.{vid}"}, ordre="created_at.asc")
        commentaires = db.lire("comments", {"video_id": f"eq.{vid}"}, ordre="created_at.asc")
        erreurs = db.lire("pipeline_errors", {"video_id": f"eq.{vid}"}, ordre="created_at.asc", limite=20)
        evenements = (
            [(v["created_at"], f"version v{v['number']} : {ETATS_VERSION.get(v.get('subtitle_state'), v.get('subtitle_state'))}")
             for v in versions]
            + [(j.get("created_at"), f"job robot {j['job_id'][:24]} : statut {j.get('status')}, dernière étape "
                                     f"{j.get('etape') or '—'} (révision {j.get('revision')})") for j in jobs]
            + [(c["created_at"], ("  ↳ réponse : " if c.get("parent_id") else "commentaire : ")
                + str(c.get("body"))[:120] + (" [résolu]" if c.get("resolved") else "")) for c in commentaires]
            + [(e["created_at"], f"ERREUR à l'étape « {e.get('step')} » : {str(e.get('message'))[:300]}") for e in erreurs])
        print("=" * 78)
        print(f"Vidéo {vid[:8]} « {video.get('title')} » — statut {video.get('status')}, "
              f"régénération {video.get('regen_state') or '—'}")
        print("-" * 78)
        for quand, texte in sorted(evenements, key=lambda x: str(x[0])):
            print(f"[{_heure(quand)}] {texte}")
        print(f"→ {diagnostic(video, versions, jobs, erreurs)}")
    return 0
