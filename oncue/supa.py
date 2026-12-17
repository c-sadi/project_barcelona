"""Petit client Supabase (PostgREST + Storage) avec la clé secrète. Bibliothèque standard uniquement."""
import json
import time
import urllib.error
import urllib.parse
import urllib.request


class ErreurSupabase(RuntimeError):
    pass


class Supabase:
    def __init__(self, url, cle, timeout=60):
        self.url, self.cle, self.timeout = url.rstrip("/"), cle, timeout

    def _entetes(self, extra=None):
        h = {"apikey": self.cle, "User-Agent": "oncue-moteur/1.0"}
        if self.cle.startswith("eyJ"):          # ancienne clé JWT ; les clés sb_secret_ n'ont que apikey
            h["Authorization"] = f"Bearer {self.cle}"
        h.update(extra or {})
        return h

    def requete(self, methode, chemin, params=None, corps=None, entetes=None, brut=None, essais=3):
        url = self.url + chemin
        if params:
            url += "?" + urllib.parse.urlencode(params, doseq=True, safe=",.()*:")
        donnees = brut if brut is not None else (json.dumps(corps).encode() if corps is not None else None)
        h = self._entetes(entetes)
        if corps is not None and brut is None:
            h.setdefault("Content-Type", "application/json")
        for essai in range(essais):
            req = urllib.request.Request(url, data=donnees, method=methode, headers=h)
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    contenu = r.read()
                    return json.loads(contenu) if contenu else None
            except urllib.error.HTTPError as e:
                detail = e.read().decode("utf-8", "replace")[:500]
                if e.code >= 500 and essai < essais - 1:
                    time.sleep(2 * (essai + 1))
                    continue
                raise ErreurSupabase(f"{methode} {chemin} → HTTP {e.code} : {detail}") from None
            except urllib.error.URLError as e:
                if essai < essais - 1:
                    time.sleep(2 * (essai + 1))
                    continue
                raise ErreurSupabase(f"{methode} {chemin} → {e.reason}") from None
        return None

    @staticmethod
    def _table(table):
        return "/rest/v1/" + urllib.parse.quote(table)

    # Filtres au format PostgREST : {"colonne": "eq.valeur"}.
    def lire(self, table, filtres=None, limite=None, ordre=None, colonnes="*"):
        params = {"select": colonnes, **(filtres or {})}
        if limite:
            params["limit"] = str(limite)
        if ordre:
            params["order"] = ordre
        return self.requete("GET", self._table(table), params) or []

    def premier(self, table, filtres=None, ordre=None):
        lignes = self.lire(table, filtres, limite=1, ordre=ordre)
        return lignes[0] if lignes else None

    def inserer(self, table, lignes, conflit=None):
        params = {"on_conflict": conflit} if conflit else None
        prefer = "return=representation" + (",resolution=merge-duplicates" if conflit else "")
        return self.requete("POST", self._table(table), params, corps=lignes, entetes={"Prefer": prefer}) or []

    def modifier(self, table, filtres, valeurs):
        return self.requete("PATCH", self._table(table), filtres, corps=valeurs,
                            entetes={"Prefer": "return=representation"}) or []

    def rpc(self, fonction, args):
        return self.requete("POST", "/rest/v1/rpc/" + fonction, corps=args)

    def signer(self, bucket, chemin, duree=604800):
        rep = self.requete("POST", f"/storage/v1/object/sign/{bucket}/{urllib.parse.quote(chemin)}",
                           corps={"expiresIn": duree})
        return self.url + "/storage/v1" + rep["signedURL"]

    def deposer(self, bucket, chemin, fichier, type_mime, ecraser=False):
        with open(fichier, "rb") as f:
            donnees = f.read()
        entetes = {"Content-Type": type_mime}
        if ecraser:
            entetes["x-upsert"] = "true"
        return self.requete("POST", f"/storage/v1/object/{bucket}/{urllib.parse.quote(chemin)}",
                            brut=donnees, entetes=entetes)


def telecharger(url, destination, timeout=300):
    req = urllib.request.Request(url, headers={"User-Agent": "oncue-moteur/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r, open(destination, "wb") as f:
        while True:
            bloc = r.read(1 << 20)
            if not bloc:
                break
            f.write(bloc)
    return destination
