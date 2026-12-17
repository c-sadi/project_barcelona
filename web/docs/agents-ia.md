# Glossaire et mémoire des agents IA

Page **Agents IA** de la plateforme (`/agents`), aussi accessible depuis un workspace client
par le bouton « Glossaire et mémoire ». Réservée à Oncue, aux founders et aux monteurs.

## Ce que l'on y gère

| Section | Table (migration 0013) | Portée |
|---|---|---|
| Glossaire : mots à écrire exactement ainsi (+ précision facultative) | `glossary_terms` | toutes les marques de l'agence, ou une seule |
| Mémoire : consignes que les agents appliquent à chaque vidéo | `agent_memories` | toutes les marques de l'agence, ou une seule |

Une consigne peut être ajoutée à la main, modifiée, mise en pause (`active = false`) ou oubliée (supprimée).
Les consignes apprises d'un commentaire portent `source = 'commentaire'` et le lien de la vidéo.

Droits (RLS) : Oncue partout ; founder sur son agence ; monteur sur son agence, pour « toutes les marques »
et pour les marques qui lui sont confiées. Les clients n'y ont pas accès.

## Ce que reçoivent les agents

`public.agent_context(p_video uuid, p_code text)` renvoie
`{ brand_id, organization_id, glossaire: [{ecrire, note}], lecons: [texte] }`
(40 consignes actives au plus, les plus récentes). La marque est trouvée par la vidéo de la plateforme
(`Jobs.platform_video_id` côté robot), sinon (vidéo absente de la plateforme) par le code du client du robot (migration 0014). Fonction réservée au rôle
service (n8n) : ni les visiteurs ni les comptes connectés ne peuvent l'appeler.

## Branchement n8n (workflow « Devpost-Workflow »)

En production depuis le 17/12/2026 (version « Glossaire et mémoire des agents »). Les nœuds HTTP
utilisent l'identifiant « Capt plateform » ; s'ils échouent, le pipeline continue sans glossaire ni mémoire.

1. **Sous-titrage** – après « Lire le client », nœud HTTP `POST /rest/v1/rpc/agent_context`
   (identifiant « Capt plateform », corps `{p_video: Jobs.platform_video_id, p_code: client_code}`).
   - Le glossaire de la plateforme s'ajoute au glossaire du robot (`Clients.glossaire`).
   - Les consignes s'ajoutent aux leçons de « Compiler les leçons (sous-titrage) ».
2. **Retours** – même appel avant « Agent retours » (`p_video` = la vidéo à modifier).
   - Le dossier envoyé à l'agent contient le glossaire et les consignes.
   - Le schéma « Format retours » gagne un champ `lecons` : les préférences durables exprimées dans les
     commentaires (pas les corrections ponctuelles), au plus 2 par passage, jamais une consigne déjà connue.
   - Nouveau nœud « Retenir les consignes » : insère chaque leçon dans `agent_memories`
     (`source = 'commentaire'`, `comment_id`, `video_id`, `brand_id`, `organization_id`).
     Les doublons sont refusés par l'index unique.
