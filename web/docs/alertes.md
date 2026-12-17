# Alertes d'échec

Quand le sous-titrage d'une vidéo ou une nouvelle version échoue, Oncue prévient les **founders de l'agence** et les **monteurs affectés au workspace**. L'équipe Oncue voit aussi ces alertes dans la cloche. Chaque alerte indique :

- **ce qui a échoué** : le sous-titrage, ou la nouvelle version ;
- **pourquoi** ;
- **comment corriger**.

## Où arrive l'alerte

| Canal | Détail |
| --- | --- |
| Cloche (en-tête du site) | Pastille rouge pour les alertes non lues, bouton **Relancer** et lien vers la vidéo. |
| E-mail | Un e-mail par founder ou monteur concerné, avec un lien vers la vidéo. Les comptes de démonstration (`@oncue.test`) ne reçoivent rien : l'alerte part à l'adresse de secours du moteur (ONCUE_EMAIL_SECOURS). |

## Ce qui déclenche une alerte

1. **Le robot de rendu signale un échec.** n8n, workflow principal, nœud « Signaler l'échec à Oncue ».
2. **Un workflow n8n plante.** Le workflow d'erreur « Oncue – Alertes d'échec » enregistre l'erreur.
3. **Une vidéo reste « en cours » plus de 10 minutes sans réponse.** La surveillance pg_cron `oncue-surveillance-videos` vérifie toutes les 2 minutes.

Il y a au plus une alerte par vidéo toutes les 10 minutes. Les vidéos de démonstration ne déclenchent pas d'alerte.

## Bouton « Relancer »

Il appelle `retry_video(v)`. Seuls Oncue, les founders et les monteurs du workspace peuvent l'utiliser.

- **Premier sous-titrage bloqué** : la version repasse en attente et n8n est relancé.
- **Nouvelle version avec des commentaires ouverts** : la régénération est redemandée.
- **Sinon** : seul le re-rendu de la vidéo avec le style actuel est relancé.

## Technique

- Migration : `supabase/migrations/0007_alertes_echecs.sql`.
- Tables :
  - `pipeline_errors` : le journal, réservé au service ;
  - `notifications` : les alertes visibles sur le site ;
  - `notification_reads` : les alertes lues, par personne.
- E-mail : un déclencheur de la base met la nouvelle alerte en file (`alertes_courriel`) et prévient `/api/moteur` ; le moteur Python l'expédie par SMTP.
- Les causes et les solutions sont rédigées par `private.explain_failure`. Pour ajouter un cas, modifiez cette fonction dans une nouvelle migration.
- Aucune variable d'environnement n'est à ajouter dans Vercel.
