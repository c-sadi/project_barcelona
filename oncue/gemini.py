"""Appel des modèles Google Gemini avec sortie JSON structurée (remplace les nœuds Agent + Output Parser de n8n)."""
import base64
import json
import time
import urllib.error
import urllib.request

API = "https://generativelanguage.googleapis.com/v1beta/"


class ErreurGemini(RuntimeError):
    pass


def _texte_reponse(rep):
    try:
        parties = rep["candidates"][0]["content"]["parts"]
    except (KeyError, IndexError, TypeError):
        raise ErreurGemini("réponse sans contenu : " + json.dumps(rep, ensure_ascii=False)[:400]) from None
    return "".join(p.get("text", "") for p in parties if not p.get("thought"))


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


def generer(cle, modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=(), timeout=180):
    """Un appel : renvoie l'objet JSON produit par le modèle, conforme à `schema` (JSON Schema)."""
    if not cle:
        raise ErreurGemini("GEMINI_API_KEY absente")
    parties = [{"text": texte}]
    for chemin in images:
        with open(chemin, "rb") as f:
            parties.append({"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(f.read()).decode()}})
    corps = {
        "systemInstruction": {"parts": [{"text": systeme}]},
        "contents": [{"role": "user", "parts": parties}],
        "generationConfig": {"temperature": temperature, "maxOutputTokens": max_jetons,
                             "responseMimeType": "application/json", "responseJsonSchema": schema},
    }
    nom = modele if modele.startswith("models/") else "models/" + modele
    req = urllib.request.Request(API + nom + ":generateContent", data=json.dumps(corps).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "x-goog-api-key": cle})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            rep = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise ErreurGemini(f"HTTP {e.code} : {e.read().decode('utf-8', 'replace')[:400]}") from None
    sortie = _extraire_json(_texte_reponse(rep))
    if not isinstance(sortie, dict):
        raise ErreurGemini("la réponse n'est pas un objet JSON")
    for champ in schema.get("required", []):
        if champ not in sortie:
            raise ErreurGemini(f"champ obligatoire absent : {champ}")
    return sortie


def agent(cle, modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=(), essais=3, attente_s=3):
    """Comme un nœud Agent n8n avec « Retry on fail » : `essais` tentatives espacées de `attente_s` secondes."""
    derniere = None
    for i in range(essais):
        try:
            return generer(cle, modele, systeme, texte, schema, temperature, max_jetons, images)
        except (ErreurGemini, ValueError, urllib.error.URLError, TimeoutError) as e:
            derniere = e
            if i < essais - 1:
                time.sleep(attente_s)
    raise ErreurGemini(f"agent en échec après {essais} essais : {derniere}")
