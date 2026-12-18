"""Appels à l'IA (Mistral ou Groq) : forme de la requête, lecture de la réponse, essais. L'API est simulée (aucun appel réseau)."""
import io
import json
import urllib.error

import pytest

from oncue import agents, ia

MISTRAL = ia.Acces("mistral", "cle-secrete")
GROQ = ia.Acces("groq", "cle-groq", 6000)

SCHEMA = {"type": "object", "properties": {"subs": {"type": "array"}}, "required": ["subs"]}


class FausseReponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


@pytest.fixture
def api(monkeypatch):
    """Remplace l'appel HTTP : note les requêtes et renvoie les réponses prévues, dans l'ordre."""
    etat = {"requetes": [], "reponses": []}

    def urlopen(req, timeout=None):
        etat["requetes"].append({"url": req.full_url, "entetes": dict(req.header_items()),
                                 "corps": json.loads(req.data)})
        rep = etat["reponses"].pop(0)
        if isinstance(rep, Exception):
            raise rep
        return FausseReponse(json.dumps(rep).encode())

    monkeypatch.setattr(ia.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(ia.time, "sleep", lambda s: None)
    return etat


def reponse(contenu):
    return {"choices": [{"message": {"role": "assistant", "content": contenu}}]}


def test_requete_et_reponse(api):
    api["reponses"].append(reponse('{"subs": [{"text": "Bonjour"}]}'))
    sortie = ia.generer(MISTRAL, "mistral-medium-latest", "Consigne", "Texte", SCHEMA,
                             temperature=0.2, max_jetons=10000)
    assert sortie == {"subs": [{"text": "Bonjour"}]}
    r = api["requetes"][0]
    assert r["url"] == "https://api.mistral.ai/v1/chat/completions"
    assert r["entetes"]["Authorization"] == "Bearer cle-secrete"
    c = r["corps"]
    assert c["model"] == "mistral-medium-latest"
    assert c["messages"] == [{"role": "system", "content": "Consigne"}, {"role": "user", "content": "Texte"}]
    assert c["temperature"] == 0.2 and c["max_tokens"] == 10000
    assert c["response_format"]["type"] == "json_schema"
    assert c["response_format"]["json_schema"]["schema"] == SCHEMA


def test_captures_envoyees_en_images(api, tmp_path):
    img = tmp_path / "capture_2.jpg"
    img.write_bytes(b"\xff\xd8jpeg")
    api["reponses"].append(reponse('{"subs": []}'))
    ia.generer(MISTRAL, "mistral-medium-latest", "S", "Regarde", SCHEMA, images=[str(img)])
    contenu = api["requetes"][0]["corps"]["messages"][1]["content"]
    assert contenu[0] == {"type": "text", "text": "Regarde"}
    assert contenu[1]["type"] == "image_url"
    assert contenu[1]["image_url"].startswith("data:image/jpeg;base64,")


def test_reponse_en_morceaux_et_bloc_de_code(api):
    api["reponses"].append(reponse([{"type": "thinking", "thinking": []},
                                    {"type": "text", "text": '```json\n{"subs": [1]}\n```'}]))
    assert ia.generer(MISTRAL, "m", "S", "T", SCHEMA) == {"subs": [1]}


def test_cle_absente():
    with pytest.raises(ia.ErreurIA, match="MISTRAL_API_KEY absente"):
        ia.generer(ia.Acces("mistral", ""), "m", "S", "T", SCHEMA)


def test_champ_obligatoire_absent(api):
    api["reponses"].append(reponse('{"autre": 1}'))
    with pytest.raises(ia.ErreurIA, match="champ obligatoire absent : subs"):
        ia.generer(MISTRAL, "m", "S", "T", SCHEMA)


def test_trois_essais_puis_echec(api):
    erreur = urllib.error.HTTPError(ia.FOURNISSEURS['mistral']['api'], 429, "Too Many Requests", {}, io.BytesIO(b'{"message":"rate"}'))
    api["reponses"] += [erreur, reponse("pas du json"), reponse('{"subs": []}')]
    assert ia.agent(MISTRAL, "m", "S", "T", SCHEMA, essais=3) == {"subs": []}
    api["reponses"] += [erreur, erreur]
    with pytest.raises(ia.ErreurIA, match="agent en échec après 2 essais : HTTP 429"):
        ia.agent(MISTRAL, "m", "S", "T", SCHEMA, essais=2)


def test_agents_branches_sur_l_ia_choisie(api, cfg):
    """Les trois agents passent par Mistral avec la clé et les modèles de la configuration."""
    api["reponses"].append(reponse(json.dumps({"reponses": []})))
    agents.repondre_commentaires(cfg, "Corrige")
    c = api["requetes"][0]
    assert c["entetes"]["Authorization"] == "Bearer " + cfg.ia_cle
    assert c["corps"]["model"] == cfg.modele_retours
    assert c["corps"]["messages"][0]["content"].startswith(agents._modele("retours_systeme.txt"))
    assert "« texte en rouge »" in c["corps"]["messages"][0]["content"]


def test_controle_indisponible_rendu_accepte(api, cfg):
    erreur = urllib.error.HTTPError(ia.FOURNISSEURS['mistral']['api'], 503, "Unavailable", {}, io.BytesIO(b"{}"))
    api["reponses"] += [erreur, erreur]
    assert agents.controler(cfg, {"client_code": "default", "subs": []}, []) == {}


@pytest.mark.parametrize("code, texte", [(402, "sans abonnement ni budget API"), (401, "clé MISTRAL_API_KEY refusée")])
def test_acces_refuse_sans_nouvel_essai(monkeypatch, code, texte):
    appels = []

    def refus(req, timeout=None):
        appels.append(1)
        raise urllib.error.HTTPError(ia.FOURNISSEURS['mistral']['api'], code, "refus", {}, io.BytesIO(b'{"message":"You need a subscription"}'))
    monkeypatch.setattr(ia.urllib.request, "urlopen", refus)
    monkeypatch.setattr(ia.time, "sleep", lambda s: None)
    with pytest.raises(ia.ErreurAcces, match=texte):
        ia.agent(MISTRAL, "mistral-medium-latest", "sys", "txt", {"type": "object"}, essais=3)
    assert len(appels) == 1


def test_requete_groq(api, tmp_path):
    img = tmp_path / "capture_1.jpg"
    img.write_bytes(b"\xff\xd8jpeg")
    api["reponses"].append(reponse('{"subs": []}'))
    ia.generer(GROQ, "openai/gpt-oss-120b", "S", "T", SCHEMA, max_jetons=10000, images=[str(img)])
    r = api["requetes"][0]
    assert r["url"] == "https://api.groq.com/openai/v1/chat/completions"
    assert r["entetes"]["Authorization"] == "Bearer cle-groq"
    c = r["corps"]
    assert c["max_completion_tokens"] == 6000 and "max_tokens" not in c        # plafond de l'offre gratuite
    assert c["reasoning_effort"] == "low"
    assert c["response_format"]["type"] == "json_schema"
    assert c["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_repli_json_simple_si_schema_refuse(api):
    refus = urllib.error.HTTPError(ia.FOURNISSEURS["groq"]["api"], 400, "Bad Request", {}, io.BytesIO(
        b'{"error":{"message":"This model does not support response format `json_schema`","param":"response_format"}}'))
    api["reponses"] += [refus, reponse('{"subs": [2]}')]
    assert ia.generer(GROQ, "autre-modele", "Consigne", "T", SCHEMA) == {"subs": [2]}
    c = api["requetes"][1]["corps"]
    assert c["response_format"] == {"type": "json_object"}
    assert '"required": ["subs"]' in c["messages"][0]["content"]


def test_attente_demandee_par_le_service(api, monkeypatch):
    pauses = []
    monkeypatch.setattr(ia.time, "sleep", pauses.append)
    limite = urllib.error.HTTPError(ia.FOURNISSEURS["groq"]["api"], 429, "Too Many Requests", {"retry-after": "12"},
                                    io.BytesIO(b"{}"))
    api["reponses"] += [limite, reponse('{"subs": []}')]
    assert ia.agent(GROQ, "m", "S", "T", SCHEMA, essais=2, attente_s=3) == {"subs": []}
    assert pauses == [12.0]


def test_config_groq(monkeypatch):
    from oncue.config import Config
    for nom in ("IA_MODELE_SOUS_TITRAGE", "IA_MODELE_CONTROLE", "IA_MODELE_RETOURS", "IA_IMAGES", "IA_MAX_JETONS",
                "MISTRAL_MODELE_SOUS_TITRAGE"):
        monkeypatch.delenv(nom, raising=False)
    monkeypatch.setenv("IA_FOURNISSEUR", "groq")
    monkeypatch.setenv("GROQ_API_KEY", "cle-groq")
    monkeypatch.setenv("MISTRAL_API_KEY", "cle-mistral")
    monkeypatch.setenv("MISTRAL_MODELE_SOUS_TITRAGE", "mistral-large-latest")   # ignoré avec groq
    cfg = Config.depuis_env()
    assert (cfg.ia.cle, cfg.ia_nom, cfg.modele_sous_titrage, cfg.ia_images, cfg.ia.max_jetons) == \
        ("cle-groq", "Groq", "openai/gpt-oss-120b", False, 6000)
    monkeypatch.setenv("IA_FOURNISSEUR", "mistral")
    cfg = Config.depuis_env()
    assert (cfg.ia.cle, cfg.modele_sous_titrage, cfg.modele_controle, cfg.ia_images) == \
        ("cle-mistral", "mistral-large-latest", "mistral-medium-latest", True)


def test_controle_sans_images_avec_groq(api, cfg, tmp_path):
    cfg.ia_fournisseur, cfg.ia_images = "groq", False
    img = tmp_path / "capture_1.jpg"
    img.write_bytes(b"x")
    api["reponses"].append(reponse('{"decision": "ok", "problemes": []}'))
    agents.controler(cfg, {"client_code": "default", "subs": "[]"}, [str(img)])
    message = api["requetes"][0]["corps"]["messages"][1]["content"]
    assert isinstance(message, str) and "Aucune capture n'est jointe" in message


def test_sans_reglage_groq_si_pas_de_cle_mistral(monkeypatch):
    from oncue.config import Config
    for nom in ("IA_FOURNISSEUR", "MISTRAL_API_KEY", "IA_MODELE_SOUS_TITRAGE", "MISTRAL_MODELE_SOUS_TITRAGE"):
        monkeypatch.delenv(nom, raising=False)
    monkeypatch.setenv("GROQ_API_KEY", "cle-groq")
    assert Config.depuis_env().ia_fournisseur == "groq"
    monkeypatch.setenv("MISTRAL_API_KEY", "cle-mistral")
    assert Config.depuis_env().ia_fournisseur == "mistral"
    monkeypatch.setenv("IA_FOURNISSEUR", "groq")
    assert Config.depuis_env().ia_fournisseur == "groq"


def test_reponse_emballee(api):
    api["reponses"].append(reponse('{"reponse": {"subs": [3]}}'))
    assert ia.generer(MISTRAL, "m", "S", "T", SCHEMA) == {"subs": [3]}
