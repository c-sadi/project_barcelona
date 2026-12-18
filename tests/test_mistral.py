"""Appels Mistral : forme de la requête, lecture de la réponse, essais. L'API est simulée (aucun appel réseau)."""
import io
import json
import urllib.error

import pytest

from oncue import agents, mistral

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

    monkeypatch.setattr(mistral.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(mistral.time, "sleep", lambda s: None)
    return etat


def reponse(contenu):
    return {"choices": [{"message": {"role": "assistant", "content": contenu}}]}


def test_requete_et_reponse(api):
    api["reponses"].append(reponse('{"subs": [{"text": "Bonjour"}]}'))
    sortie = mistral.generer("cle-secrete", "mistral-medium-latest", "Consigne", "Texte", SCHEMA,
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
    mistral.generer("cle", "mistral-medium-latest", "S", "Regarde", SCHEMA, images=[str(img)])
    contenu = api["requetes"][0]["corps"]["messages"][1]["content"]
    assert contenu[0] == {"type": "text", "text": "Regarde"}
    assert contenu[1]["type"] == "image_url"
    assert contenu[1]["image_url"].startswith("data:image/jpeg;base64,")


def test_reponse_en_morceaux_et_bloc_de_code(api):
    api["reponses"].append(reponse([{"type": "thinking", "thinking": []},
                                    {"type": "text", "text": '```json\n{"subs": [1]}\n```'}]))
    assert mistral.generer("cle", "m", "S", "T", SCHEMA) == {"subs": [1]}


def test_cle_absente():
    with pytest.raises(mistral.ErreurIA, match="MISTRAL_API_KEY absente"):
        mistral.generer("", "m", "S", "T", SCHEMA)


def test_champ_obligatoire_absent(api):
    api["reponses"].append(reponse('{"autre": 1}'))
    with pytest.raises(mistral.ErreurIA, match="champ obligatoire absent : subs"):
        mistral.generer("cle", "m", "S", "T", SCHEMA)


def test_trois_essais_puis_echec(api):
    erreur = urllib.error.HTTPError(mistral.API, 429, "Too Many Requests", {}, io.BytesIO(b'{"message":"rate"}'))
    api["reponses"] += [erreur, reponse("pas du json"), reponse('{"subs": []}')]
    assert mistral.agent("cle", "m", "S", "T", SCHEMA, essais=3) == {"subs": []}
    api["reponses"] += [erreur, erreur]
    with pytest.raises(mistral.ErreurIA, match="agent en échec après 2 essais : HTTP 429"):
        mistral.agent("cle", "m", "S", "T", SCHEMA, essais=2)


def test_agents_branches_sur_mistral(api, cfg):
    """Les trois agents passent par Mistral avec la clé et les modèles de la configuration."""
    api["reponses"].append(reponse(json.dumps({"reponses": []})))
    agents.repondre_commentaires(cfg, "Corrige")
    c = api["requetes"][0]
    assert c["entetes"]["Authorization"] == "Bearer " + cfg.mistral_cle
    assert c["corps"]["model"] == cfg.modele_retours
    assert c["corps"]["messages"][0]["content"] == agents._modele("retours_systeme.txt")


def test_controle_indisponible_rendu_accepte(api, cfg):
    erreur = urllib.error.HTTPError(mistral.API, 503, "Unavailable", {}, io.BytesIO(b"{}"))
    api["reponses"] += [erreur, erreur]
    assert agents.controler(cfg, {"client_code": "default", "subs": []}, []) == {}


@pytest.mark.parametrize("code, texte", [(402, "sans abonnement ni budget API"), (401, "clé MISTRAL_API_KEY refusée")])
def test_acces_refuse_sans_nouvel_essai(monkeypatch, code, texte):
    appels = []

    def refus(req, timeout=None):
        appels.append(1)
        raise urllib.error.HTTPError(mistral.API, code, "refus", {}, io.BytesIO(b'{"message":"You need a subscription"}'))
    monkeypatch.setattr(mistral.urllib.request, "urlopen", refus)
    monkeypatch.setattr(mistral.time, "sleep", lambda s: None)
    with pytest.raises(mistral.ErreurAcces, match=texte):
        mistral.agent("cle", "mistral-medium-latest", "sys", "txt", {"type": "object"}, essais=3)
    assert len(appels) == 1
