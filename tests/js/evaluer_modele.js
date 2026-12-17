// Évalue un texte n8n « ={{ … }} » hors de n8n. Entrée : { modele, json, noeuds }. Sortie : le texte obtenu.
const lire = () => new Promise((ok) => { let s = ''; process.stdin.on('data', (d) => (s += d)); process.stdin.on('end', () => ok(s)); });
(async () => {
  const e = JSON.parse(await lire());
  const $json = e.json || {};
  const $ = (nom) => ({ first: () => ({ json: (e.noeuds || {})[nom][0] }) });
  let m = e.modele.startsWith('=') ? e.modele.slice(1) : e.modele;
  const texte = m.replace(/\{\{([\s\S]*?)\}\}(?!\})/g, (_, expr) => {
    const v = new Function('$json', '$', 'return (' + expr + ');')($json, $);
    return v === undefined || v === null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
  });
  process.stdout.write(texte);
})().catch((err) => { console.error(err); process.exit(1); });
