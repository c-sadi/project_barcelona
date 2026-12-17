// Exécute le code d'un nœud « Code » n8n hors de n8n, pour comparer avec le portage Python.
// Entrée (stdin, JSON) : { code, input: [json…], noeuds: { "Nom": [json…] } }. Sortie : tableau des json produits.
const lire = () => new Promise((ok) => { let s = ''; process.stdin.on('data', (d) => (s += d)); process.stdin.on('end', () => ok(s)); });
(async () => {
  const e = JSON.parse(await lire());
  const items = (l) => (l || []).map((json) => ({ json }));
  const $input = { all: () => items(e.input), first: () => items(e.input)[0] };
  const $ = (nom) => {
    if (!(nom in (e.noeuds || {}))) throw new Error('nœud inconnu : ' + nom);
    return { all: () => items(e.noeuds[nom]), first: () => items(e.noeuds[nom])[0] };
  };
  const f = new Function('$input', '$', 'return (async () => {' + e.code + '\n})();');
  const sortie = await f($input, $);
  process.stdout.write(JSON.stringify((sortie || []).map((i) => i.json)));
})().catch((err) => { console.error(err); process.exit(1); });
