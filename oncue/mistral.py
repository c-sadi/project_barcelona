"""Appel des modèles Mistral (API « chat completions ») avec sortie JSON structurée.

Remplace Google Gemini (exclu : réutilisation des données en offre gratuite, hors de notre cadre B2B).
Remplace les nœuds Agent + Output Parser de n8n. Les consignes et les schémas restent ceux d'origine
(oncue/prompts/). Seuls les modèles stables de Mistral sont prévus (pas de modèles « Labs » ou « preview »).
"""
import base64
import json
import time
import urllib.error
import urllib.request

API = "https://api.mistral.ai/v1/chat/completions"


class ErreurIA(RuntimeError):
    pass


class ErreurAcces(ErreurIA):
    """Clé refusée ou compte sans crédit : inutile de réessayer."""


EXPLICATIONS = {
    401: "clé MISTRAL_API_KEY refusée (vérifiez-la sur console.mistral.ai → API Keys)",
    402: "compte Mistral sans abonnement ni budget API (console.mistral.ai → Billing : activer un plan)",
    403: "accès refusé par Mistral pour ce modèle ou cette clé",
}


def _texte_reponse(rep):
    try:
        contenu = rep["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise ErreurIA("réponse sans contenu : " + json.dumps(rep, ensure_ascii=False)[:400]) from None
    if isinstance(contenu, list):  # certains modèles renvoient des morceaux (texte, raisonnement…)
        contenu = "".join(m.get("text", "") for m in contenu if isinstance(m, dict) and m.get("type") == "text")
    if not isinstance(contenu, str) or not contenu.strip():
        raise ErreurIA("réponse vide")
    return contenu


def _extraire_json(texte):
    t = texte.strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else t
        t = t.rsplit("```", 1)[0]
    try:
        return json.loads(t)
    except ValueError:
        debut, fin = t.find("{"), t.rfind("}")
        if debut >= 0 and fin > debut:
            return json.loads(t[debut:fin + 1])
        raise


def requete(modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=()):
    """Corps de la requête : consigne système, message (texte puis captures JPEG), format JSON imposé."""
    if images:
        contenu = [{"type": "text", "text": texte}]
        for chemin in images:
            with open(chemin, "rb") as f:
                donnees = base64.b64encode(f.read()).decode()
            contenu.append({"type": "image_url", "image_url": "data:image/jpeg;base64," + donnees})
    else:
        contenu = texte
    return {
        "model": modele,
        "messages": [{"role": "system", "content": systeme}, {"role": "user", "content": contenu}],
        "temperature": temperature,
        "max_tokens": max_jetons,
        "response_format": {"type": "json_schema",
                            "json_schema": {"name": "reponse", "schema": schema, "strict": False}},
    }


def generer(cle, modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=(), timeout=180):
    """Un appel : renvoie l'objet JSON produit par le modèle, conforme à `schema` (JSON Schema)."""
    if not cle:
        raise ErreurAcces("MISTRAL_API_KEY absente (fichier .env en local, secret GitHub en ligne)")
    corps = requete(modele, systeme, texte, schema, temperature, max_jetons, images)
    req = urllib.request.Request(API, data=json.dumps(corps).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "Accept": "application/json",
                                          "Authorization": "Bearer " + cle})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            rep = json.loads(r.read())
    except urllib.error.HTTPError as e:
        detail = f"HTTP {e.code} : {e.read().decode('utf-8', 'replace')[:400]}"
        if e.code in EXPLICATIONS:
            raise ErreurAcces(f"{EXPLICATIONS[e.code]} — {detail}") from None
        raise ErreurIA(detail) from None
    sortie = _extraire_json(_texte_reponse(rep))
    if not isinstance(sortie, dict):
        raise ErreurIA("la réponse n'est pas un objet JSON")
    for champ in schema.get("required", []):
        if champ not in sortie:
            raise ErreurIA(f"champ obligatoire absent : {champ}")
    return sortie


def agent(cle, modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=(), essais=3, attente_s=3):
    """Comme un nœud Agent n8n avec « Retry on fail » : `essais` tentatives espacées de `attente_s` secondes."""
    derniere = None
    for i in range(essais):
        try:
            return generer(cle, modele, systeme, texte, schema, temperature, max_jetons, images)
        except ErreurAcces:
            raise
        except (ErreurIA, ValueError, urllib.error.URLError, TimeoutError) as e:
            derniere = e
            print(f"  essai {i + 1}/{essais} de l'IA ({modele}) raté : {e}", flush=True)
            if i < essais - 1:
                time.sleep(attente_s)
    raise ErreurIA(f"agent en échec après {essais} essais : {derniere}")
