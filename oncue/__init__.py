"""Moteur Oncue : remplace les 4 workflows n8n d'origine, en Python, lancé dans GitHub Actions.

- plateforme : sous-titrage des versions importées (transcription, agent Mistral, rendu, contrôle qualité,
  nouvelle version) et régénération après commentaires (agent retours).
- style : application immédiate d'un style enregistré dans l'éditeur (re-rendu des vidéos concernées).
- synchro : synchronisation des styles plateforme ↔ robot.
- alertes : e-mails d'échec aux founders et monteurs, journal des erreurs.
"""
