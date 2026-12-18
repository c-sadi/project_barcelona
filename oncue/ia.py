"""Appel des modèles d'IA (API « chat completions », format OpenAI) avec sortie JSON structurée.

Deux fournisseurs, au choix (variable IA_FOURNISSEUR) :
- « mistral » : Mistral (offre payante : pas d'entraînement sur nos données) ;
- « groq »    : Groq (pas d'entraînement sur nos données ; offre gratuite limitée, pratique pour tester).
Gemini est exclu (réutilisation des données en offre gratuite, hors de notre cadre B2B).
Remplace les nœuds Agent + Output Parser de n8n. Consignes et schémas d'origine : oncue/prompts/.
"""
import base64
import json
import time
import urllib.error
import urllib.request
from dataclasses import dataclass

FOURNISSEURS = {
    "mistral": {"nom": "Mistral", "api": "https://api.mistral.ai/v1/chat/completions", "variable": "MISTRAL_API_KEY",
                "console": "console.mistral.ai"},
    "groq": {"nom": "Groq", "api": "https://api.groq.com/openai/v1/chat/completions", "variable": "GROQ_API_KEY",
             "console": "console.groq.com"},
}


@dataclass
class Acces:
    fournisseur: str        # « mistral » ou « groq »
    cle: str
    max_jetons: int = 0     # plafond de la réponse (0 = celui de l'agent) ; utile pour l'offre gratuite de Groq

    @property
    def infos(self):
        return FOURNISSEURS[self.fournisseur]


class ErreurIA(RuntimeError):
    def __init__(self, message, attente=0):
        super().__init__(message)
        self.attente = attente      # secondes demandées par le service avant de réessayer (HTTP 429)


class ErreurAcces(ErreurIA):
    """Clé refusée, compte sans crédit ou requête trop grosse pour l'offre : inutile de réessayer."""


def _explication(acces, code):
    i = acces.infos
    return {
        401: f"clé {i['variable']} refusée (vérifiez-la sur {i['console']} → API Keys)",
        402: f"compte {i['nom']} sans abonnement ni budget API ({i['console']} → Billing : activer un plan)",
        403: f"accès refusé par {i['nom']} pour ce modèle ou cette clé",
        413: f"requête trop grosse pour la limite de jetons par minute de votre offre {i['nom']}",
    }.get(code)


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


def requete(acces, modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=(), json_simple=False):
    """Corps de la requête : consigne système, message (texte puis captures JPEG), format JSON imposé.
    json_simple : repli quand le modèle refuse un schéma JSON (le schéma passe alors dans la consigne)."""
    groq = acces.fournisseur == "groq"
    if images:
        contenu = [{"type": "text", "text": texte}]
        for chemin in images:
            with open(chemin, "rb") as f:
                url = "data:image/jpeg;base64," + base64.b64encode(f.read()).decode()
            contenu.append({"type": "image_url", "image_url": {"url": url} if groq else url})
    else:
        contenu = texte
    if acces.max_jetons:
        max_jetons = min(max_jetons, acces.max_jetons)
    if json_simple:
        systeme += ("\n\nRéponds uniquement par un objet JSON conforme à ce schéma JSON :\n"
                    + json.dumps(schema, ensure_ascii=False))
        format_ = {"type": "json_object"}
    else:
        format_ = {"type": "json_schema", "json_schema": {"name": "reponse", "schema": schema, "strict": False}}
    corps = {"model": modele,
             "messages": [{"role": "system", "content": systeme}, {"role": "user", "content": contenu}],
             "temperature": temperature,
             ("max_completion_tokens" if groq else "max_tokens"): max_jetons,
             "response_format": format_}
    if groq and modele.startswith("openai/gpt-oss"):
        corps["reasoning_effort"] = "low"   # modèle qui « réfléchit » : court, pour rester rapide et sous les limites
    return corps


def _appel(acces, corps, timeout):
    req = urllib.request.Request(acces.infos["api"], data=json.dumps(corps).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "Accept": "application/json",
                                          "Authorization": "Bearer " + acces.cle, "User-Agent": "oncue-moteur/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def generer(acces, modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=(), timeout=180):
    """Un appel : renvoie l'objet JSON produit par le modèle, conforme à `schema` (JSON Schema)."""
    if not acces.cle:
        raise ErreurAcces(f"{acces.infos['variable']} absente (fichier .env en local, secret GitHub en ligne)")
    json_simple = False
    while True:
        corps = requete(acces, modele, systeme, texte, schema, temperature, max_jetons, images, json_simple)
        try:
            rep = _appel(acces, corps, timeout)
            break
        except urllib.error.HTTPError as e:
            detail = f"HTTP {e.code} : {e.read().decode('utf-8', 'replace')[:400]}"
            if e.code == 400 and not json_simple and "response_format" in detail and "json_schema" in detail:
                json_simple = True          # modèle sans schéma JSON : on réessaie en JSON simple
                continue
            if _explication(acces, e.code):
                raise ErreurAcces(f"{_explication(acces, e.code)} — {detail}") from None
            try:
                attente = float(e.headers.get("retry-after") or 0) if e.headers else 0
            except ValueError:
                attente = 0
            raise ErreurIA(detail, attente) from None
    texte_rep = _texte_reponse(rep)
    sortie = _extraire_json(texte_rep)
    if not isinstance(sortie, dict):
        raise ErreurIA("la réponse n'est pas un objet JSON")
    requis = schema.get("required", [])
    if any(c not in sortie for c in requis) and len(sortie) == 1:   # réponse emballée : {"reponse": {...}}
        dedans = next(iter(sortie.values()))
        if isinstance(dedans, dict) and all(c in dedans for c in requis):
            sortie = dedans
    for champ in requis:
        if champ not in sortie:
            raise ErreurIA(f"champ obligatoire absent : {champ} (début de la réponse : {texte_rep[:200]!r})")
    return sortie


def agent(acces, modele, systeme, texte, schema, temperature=0.2, max_jetons=8192, images=(), essais=3, attente_s=3):
    """Comme un nœud Agent n8n avec « Retry on fail » : `essais` tentatives espacées de `attente_s` secondes
    (ou du délai demandé par le service s'il limite le nombre d'appels, au plus 60 s)."""
    derniere = None
    for i in range(essais):
        try:
            return generer(acces, modele, systeme, texte, schema, temperature, max_jetons, images)
        except ErreurAcces:
            raise
        except (ErreurIA, ValueError, urllib.error.URLError, TimeoutError) as e:
            derniere = e
            print(f"  essai {i + 1}/{essais} de l'IA ({acces.infos['nom']} {modele}) raté : {e}", flush=True)
            if i < essais - 1:
                time.sleep(min(60, max(attente_s, getattr(e, "attente", 0) or 0)))
    raise ErreurIA(f"agent en échec après {essais} essais : {derniere}")
