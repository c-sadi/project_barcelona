"""E-mails du moteur (remplacent les nœuds Gmail de n8n). Envoi SMTP ; sans réglages SMTP, rien n'est envoyé."""
import json
import re
import smtplib
import ssl
from email.message import EmailMessage

from .textes import echapper_html as esc

BOUTON = ("background:#3070C8;color:#ffffff;padding:14px 28px;border-radius:6px;text-decoration:none;"
          "font-weight:bold;display:inline-block")


def envoyer(cfg, destinataire, sujet, html):
    if not destinataire:
        print(f"E-mail non envoyé (aucun destinataire) : {sujet}")
        return False
    if not (cfg.smtp_utilisateur and cfg.smtp_mot_de_passe):
        print(f"E-mail non envoyé (SMTP non configuré) → {destinataire} : {sujet}")
        return False
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = sujet, cfg.email_expediteur, destinataire
    msg.set_content(re.sub(r"<[^>]+>", " ", html))
    msg.add_alternative(html, subtype="html")
    contexte = ssl.create_default_context()
    if cfg.smtp_port == 465:
        with smtplib.SMTP_SSL(cfg.smtp_hote, cfg.smtp_port, context=contexte, timeout=30) as s:
            s.login(cfg.smtp_utilisateur, cfg.smtp_mot_de_passe)
            s.send_message(msg)
    else:
        with smtplib.SMTP(cfg.smtp_hote, cfg.smtp_port, timeout=30) as s:
            s.starttls(context=contexte)
            s.login(cfg.smtp_utilisateur, cfg.smtp_mot_de_passe)
            s.send_message(msg)
    return True


def envoyer_sans_bloquer(cfg, destinataire, sujet, html):
    try:
        return envoyer(cfg, destinataire, sujet, html)
    except Exception as e:      # un e-mail raté ne doit jamais arrêter le traitement
        print(f"E-mail en échec → {destinataire} : {e}")
        return False


# --------------------------------------------------------------------------- « Prévenir : vidéo prête »
def video_prete(cfg, retour, job, numero, duree_version):
    try:
        style = json.loads(retour.get("style") or "{}")
    except ValueError:
        style = {}
    try:
        subs = json.loads(retour.get("subs") or "[]")
    except ValueError:
        subs = []
    titre = esc(retour.get("title") or job.get("title"))
    lien = f"{cfg.site_url}/review/{job.get('platform_video_id')}"
    marque = esc(style.get("client") or str(retour.get("client_code") or "").upper() or "Style par défaut")
    fin = max([float(s.get("end") or 0) for s in subs] + [0])
    try:
        duree = round(float(duree_version)) if duree_version else round(fin)
    except (TypeError, ValueError):
        duree = round(fin)
    nb_impact = sum(1 for s in subs if isinstance(s.get("impact"), list) and s["impact"])
    genres = list(dict.fromkeys(s.get("genre") for s in subs if s.get("genre")))
    variantes = esc(", ".join(genres)) if genres else "aucune (style de la marque partout)"
    corrections = max(0, int(retour.get("attempt") or 1) - 1)
    qc = (f"Validé après {corrections} correction{'s' if corrections > 1 else ''}." if corrections > 0
          else "Validé du premier coup.")

    def ligne(a, v):
        return (f'<tr><td style="padding:6px 10px;color:#666;text-align:left">{a}</td>'
                f'<td style="padding:6px 10px;font-weight:bold;text-align:left">{v}</td></tr>')

    points = ["Lisibilité du texte", "Cadrage dans la zone sûre", "Longueur des lignes", "Respect du style de la marque",
              "Orthographe", "Grammaire et conjugaison", "Mots mis en impact", "Variantes de style"]
    html = ('<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:540px;margin:0 auto;text-align:center">'
            '<p>Bonjour,</p>'
            f'<p>La vidéo <b>{titre}</b> a été sous-titrée et contrôlée automatiquement (version V{numero}). Elle attend votre '
            'validation sur Oncue, avec le statut « Requiert validation ».</p>'
            f'<p style="margin:26px 0"><a href="{esc(lien)}" style="{BOUTON}">Regarder la vidéo</a></p>'
            '<h3 style="margin:24px 0 8px">Résumé du traitement</h3>'
            '<table style="margin:0 auto;border-collapse:collapse">' + ligne("Style utilisé", marque)
            + ligne("Durée de la vidéo (environ)", f"{duree} s") + ligne("Sous-titres", len(subs))
            + ligne("Variantes de style choisies", variantes) + ligne("Sous-titres avec mots en impact", nb_impact) + '</table>'
            '<h3 style="margin:24px 0 8px">Contrôle qualité</h3>'
            f'<p>{qc} Points vérifiés par le second agent sur 2 captures de la vidéo et sur le texte des sous-titres :</p>'
            '<p style="line-height:1.9">' + " &nbsp; ".join("✓ " + p for p in points) + '</p>'
            '<p style="color:#666;font-size:13px;margin-top:24px">La validation se fait uniquement sur la plateforme : approuvez '
            'la vidéo, ou laissez des commentaires puis cliquez sur « Régénérer » pour qu’une correction automatique soit '
            'appliquée. Tant qu’il reste des commentaires non résolus, la vidéo ne peut pas être approuvée.</p>'
            '</div>')
    return envoyer_sans_bloquer(cfg, cfg.email_equipe, "Vidéo prête à valider : " + str(job.get("title") or ""), html)


# --------------------------------------------------------------------------- « Alerte rendu en échec »
def rendu_en_echec(cfg, retour, job, problemes=()):
    titre = esc(job.get("title") or retour.get("title") or retour.get("job_id") or "vidéo inconnue")
    refus_qc = retour.get("status") == "success"
    etapes = {"transcription": "la transcription de l’audio", "render": "le rendu de la vidéo"}
    tentative = int(retour.get("attempt") or 1)
    intro = (f"Le contrôle qualité a refusé le rendu après {tentative} tentatives. La vidéo n’a pas été envoyée sur Oncue."
             if refus_qc else
             f"Le traitement s’est arrêté pendant {etapes.get(retour.get('phase'), 'une étape du traitement')} (tentative {tentative}).")
    if refus_qc:
        cause = ('<ul style="margin:8px 0">' + "".join(f"<li>{esc(p)}</li>" for p in problemes) + "</ul>"
                 if problemes else "<p>Aucun détail fourni par le contrôle qualité.</p>")
    else:
        cause = ('<p style="background:#f5f5f5;padding:10px 12px;border-radius:6px;font-family:monospace;font-size:13px">'
                 + esc(retour.get("errors") or "aucun détail") + "</p>")
    bouton = (f'<p style="margin:28px 0 12px"><a href="{cfg.site_url}" style="background:#1a73e8;color:#ffffff;padding:12px 24px;'
              'border-radius:6px;text-decoration:none;font-weight:bold;display:inline-block">Ouvrir Oncue</a></p>')
    bouton_github = (f'<p style="margin:0 0 24px"><a href="{esc(retour["run_url"])}" style="color:#1a73e8;text-decoration:none;'
                     'font-weight:bold">Voir le détail sur GitHub →</a></p>' if retour.get("run_url") else "")
    html = ('<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:560px">'
            f'<p>Bonjour,</p><p>Le sous-titrage de la vidéo <b>{titre}</b> a échoué.</p><p>{intro}</p>'
            f'<h3 style="margin:24px 0 8px">{"Problèmes relevés" if refus_qc else "Cause"}</h3>{cause}'
            '<h3 style="margin:24px 0 8px">Que faire ?</h3>'
            '<p>Relancez le traitement depuis la cloche des notifications d’Oncue (bouton « Relancer »). Si l’échec se répète, '
            'le détail technique est disponible sur GitHub.</p>' + bouton + bouton_github +
            '<p style="color:#666;font-size:13px">Le job est marqué en échec dans la base.</p></div>')
    sujet = "Échec du sous-titrage : " + str(job.get("title") or retour.get("title") or retour.get("job_id") or "")
    return envoyer_sans_bloquer(cfg, cfg.email_equipe, sujet, html)


# --------------------------------------------------------------------------- « Diagnostiquer le blocage »
def blocage(cfg, job, etape, minutes):
    quoi = "la transcription (robot)" if etape == "transcription" else "le rendu de la vidéo"
    etat = f"Étape en cours depuis plus de {minutes} minutes, bloquée à l’étape « {etape} »"
    if re.search(r"transcri|whisper|groq|audio", etape, re.I):
        causes = [("La transcription est bloquée : limite ou panne du service Groq (Whisper), vidéo très longue.",
                   "Vérifiez la clé GROQ_API_KEY et le quota sur console.groq.com, puis relancez depuis la cloche d’Oncue.")]
    elif re.search(r"rendu|render|sous-titr", etape, re.I):
        causes = [("Le rendu vidéo est trop long : vidéo lourde ou longue, machine GitHub lente.",
                   "Relancez depuis la cloche d’Oncue ; sinon réimportez une vidéo plus courte ou plus légère.")]
    else:
        causes = [("Une étape du robot ne se termine pas.",
                   "Ouvrez le lancement dans GitHub Actions pour voir l’étape bloquée, puis relancez depuis Oncue.")]
    titre = esc(job.get("title") or job.get("job_id"))
    liste = "".join(f'<li style="margin-bottom:10px"><b>{esc(c)}</b><br>Comment résoudre : {esc(s)}</li>' for c, s in causes)
    lien = (f'<p><a href="{esc(cfg.url_lancement)}" style="color:#1a73e8;font-weight:bold">Voir le lancement sur GitHub →</a></p>'
            if cfg.url_lancement else "")
    html = ('<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:560px"><p>Bonjour,</p>'
            f'<p>Le sous-titrage de la vidéo <b>{titre}</b> est bloqué : {quoi} dure plus de {minutes} minutes sans réponse.</p>'
            f'<p><b>État constaté :</b> {esc(etat)}</p><h3 style="margin:20px 0 8px">Causes possibles et solutions</h3>'
            f'<ul style="padding-left:20px">{liste}</ul>{lien}'
            '<p style="color:#666;font-size:13px">Le job est marqué en échec. Relancez depuis la cloche des notifications d’Oncue.</p></div>')
    sujet = f"Sous-titrage bloqué (plus de {minutes} min) : " + str(job.get("title") or job.get("job_id"))
    return envoyer_sans_bloquer(cfg, cfg.email_equipe, sujet, html)


# --------------------------------------------------------------------------- « Prévenir : marque inconnue »
def marque_inconnue(cfg, titre, marque, jeton):
    lien = f"{cfg.site_url}/marque/{jeton}"
    html = (f"<p>Bonjour,</p><p>La vidéo <b>{esc(titre)}</b> a été importée sur Oncue, mais la marque choisie "
            f"(<b>{esc(marque)}</b>) n’a pas de style de sous-titres enregistré.</p>"
            "<p><b>Le traitement est en pause</b> tant que vous n’avez pas répondu. Trois choix sont possibles, depuis le "
            "lien ci-dessous (connexion à Oncue demandée) :</p><ul>"
            "<li><b>Continuer avec le style par défaut</b> : la vidéo est sous-titrée en blanc, police Inter, sans identité de marque.</li>"
            "<li><b>Créer un style pour cette marque</b> : indiquez son nom, ses alias et sa couleur. Le style reprend le style "
            "par défaut et pourra être affiné ensuite dans l’éditeur de style.</li>"
            "<li><b>Arrêter la génération</b> : rien n’est lancé, la vidéo reste sur Oncue.</li></ul>"
            f'<p style="margin:26px 0"><a href="{esc(lien)}" style="{BOUTON}">Choisir une action</a></p>'
            "<p style=\"color:#666;font-size:13px\">Pour éviter ce mail, enregistrez le style de la marque dans Oncue avant l’import.</p>")
    return envoyer_sans_bloquer(cfg, cfg.email_equipe, f"Marque non reconnue : {titre}", html)


# --------------------------------------------------------------------------- « Oncue – Alertes d'échec »
def alertes_echec(cfg, donnees):
    """Un e-mail par destinataire (founders de l'agence et monteurs). Pas de détail technique : la relance se fait
    depuis la cloche du site. Les comptes de démonstration (adresse en .test) ne reçoivent rien : l'alerte part à
    l'adresse de secours."""
    n = donnees.get("notification") or {}
    infos = donnees.get("infos") or {}
    dest = donnees.get("destinataires") if isinstance(donnees.get("destinataires"), list) else []
    reels = [d for d in dest if d.get("email") and not re.search(r"\.test$", d["email"], re.I)]
    demo = [d for d in dest if d.get("email") and re.search(r"\.test$", d["email"], re.I)]
    lien = f"{cfg.site_url}/review/{n.get('video_id')}"
    quoi = "Le sous-titrage" if n.get("kind") == "echec_sous_titres" else "La nouvelle version"
    titre = esc(infos.get("video") or "votre vidéo")

    def html(note):
        return ('<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:540px;margin:0 auto;text-align:center">'
                '<p>Bonjour,</p>'
                f'<p>{quoi} de la vidéo <b>{titre}</b>' + (f" ({esc(infos['client'])})" if infos.get("client") else "") + ' a échoué.</p>'
                '<p>Pour relancer, ouvrez la cloche des notifications en haut à droite d\'Oncue et cliquez sur « Relancer ».</p>'
                f'<p style="margin:26px 0"><a href="{esc(lien)}" style="{BOUTON}">Voir la vidéo</a></p>'
                + (f'<p style="color:#888;font-size:12px">{esc(note)}</p>' if note else "") + '</div>')

    sujet = "Échec : " + str(infos.get("video") or "vidéo")
    envois = [(d["email"], html("")) for d in reels]
    if not reels:
        qui = ", ".join(f"{d['email']} ({d.get('role')})" for d in demo) or "aucun founder ni monteur"
        envois.append((cfg.email_secours, html(f"Envoyé à l'adresse de secours : destinataires prévus = {qui}.")))
    return [envoyer_sans_bloquer(cfg, a, sujet, h) for a, h in envois]
