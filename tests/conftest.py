"""Doublures pour tester le moteur sans réseau : base Supabase en mémoire, robot et agents simulés."""
import copy
import itertools
import sys
import uuid
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from oncue.config import Config  # noqa: E402


def _valeur(v):
    return {"true": True, "false": False, "null": None}.get(v, v)


def _correspond(ligne, col, filtre):
    op, _, val = filtre.partition(".")
    x = ligne.get(col)
    if op == "eq":
        return str(x) == val if not isinstance(x, bool) else x == _valeur(val)
    if op == "is":
        return x is _valeur(val)
    if op == "in":
        return str(x) in val.strip("()").split(",")
    if op == "lt":
        return x is not None and float(x) < float(val)
    if op == "ilike":
        return x is not None and str(x).lower() == val.lower()
    raise AssertionError(f"filtre non géré : {filtre}")


class FausseBase:
    """Assez de PostgREST pour le moteur : lire / premier / inserer / modifier / rpc / signer / deposer."""

    def __init__(self):
        self.tables = {}
        self.rpcs = {}
        self.depots = []
        self.ids = itertools.count(1)

    def lire(self, table, filtres=None, limite=None, ordre=None, colonnes="*"):
        lignes = [l for l in self.tables.get(table, [])
                  if all(_correspond(l, c, f) for c, f in (filtres or {}).items())]
        if ordre:
            col, _, sens = ordre.partition(".")
            lignes.sort(key=lambda l: str(l.get(col) or ""), reverse=sens == "desc")
        return copy.deepcopy(lignes[:limite] if limite else lignes)

    def premier(self, table, filtres=None, ordre=None):
        l = self.lire(table, filtres, 1, ordre)
        return l[0] if l else None

    def inserer(self, table, lignes, conflit=None):
        lignes = lignes if isinstance(lignes, list) else [lignes]
        t = self.tables.setdefault(table, [])
        sortie = []
        for l in lignes:
            l = copy.deepcopy(l)
            existante = next((x for x in t if conflit and x.get(conflit) == l.get(conflit)), None)
            if existante:
                existante.update(l)
                sortie.append(copy.deepcopy(existante))
                continue
            l.setdefault("id", next(self.ids))
            if table == "decisions_marque":          # valeur par défaut de la colonne (gen_random_uuid())
                l.setdefault("jeton", str(uuid.uuid4()))
            l.setdefault("created_at", f"2026-12-17T00:00:{len(t):02d}")
            t.append(l)
            sortie.append(copy.deepcopy(l))
        return sortie

    def modifier(self, table, filtres, valeurs):
        faits = []
        for l in self.tables.get(table, []):
            if all(_correspond(l, c, f) for c, f in filtres.items()):
                l.update(copy.deepcopy(valeurs))
                faits.append(copy.deepcopy(l))
        return faits

    def rpc(self, fonction, args):
        f = self.rpcs.get(fonction)
        return f(args) if f else {}

    def signer(self, bucket, chemin, duree=604800):
        return f"https://exemple.test/storage/v1/object/sign/{bucket}/{chemin}?token=x"

    def deposer(self, bucket, chemin, fichier, type_mime, ecraser=False):
        self.depots.append((bucket, chemin, type_mime))
        return {"Key": f"{bucket}/{chemin}"}


@pytest.fixture
def cfg(tmp_path):
    return Config(supabase_url="https://exemple.test", supabase_cle="cle-test", ia_fournisseur="mistral", ia_cle="cle-test",
                  modele_sous_titrage="mistral-medium-latest", modele_controle="mistral-medium-latest",
                  modele_retours="mistral-medium-latest", site_url="https://oncue.test",
                  email_equipe="equipe@oncue.test", email_secours="secours@oncue.test", smtp_hote="", smtp_port=465,
                  smtp_utilisateur="", smtp_mot_de_passe="", email_expediteur="", delai_phase_s=300,
                  url_lancement="https://github.com/c-sadi/project_barcelona/actions/runs/1", dossier_travail=tmp_path)


@pytest.fixture
def db():
    return FausseBase()
