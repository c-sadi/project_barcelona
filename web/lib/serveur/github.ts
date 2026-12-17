/**
 * Lance le moteur Oncue (workflow GitHub Actions « oncue.yml » du dépôt du moteur) : remplace les webhooks n8n.
 * UNIQUEMENT côté serveur : GITHUB_TOKEN est une variable privée (Vercel, type « Secret »).
 * Jeton « fine-grained » limité au dépôt du moteur, permission « Actions : lecture et écriture ».
 */
export type Action = "plateforme" | "style";

export async function lancerMoteur(action: Action, extra: { brand_id?: string; video_id?: string } = {}) {
  const jeton = process.env.GITHUB_TOKEN;
  const depot = process.env.GITHUB_REPO || "c-sadi/project_barcelona";
  const branche = process.env.GITHUB_REF || "main";
  if (!jeton) {
    console.warn("GITHUB_TOKEN absent : le moteur passera au prochain passage programmé (toutes les heures).");
    return { lance: false, raison: "jeton GitHub non configuré" };
  }
  const inputs: Record<string, string> = { action };
  if (extra.brand_id) inputs.brand_id = extra.brand_id;
  if (extra.video_id) inputs.video_id = extra.video_id;
  const rep = await fetch(`https://api.github.com/repos/${depot}/actions/workflows/oncue.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jeton}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "oncue-site",
    },
    body: JSON.stringify({ ref: branche, inputs }),
    cache: "no-store",
  }).catch((e: unknown) => {
    console.error("GitHub injoignable :", e);
    return null;
  });
  if (!rep) return { lance: false, raison: "GitHub injoignable" };
  if (!rep.ok) {
    console.error("Lancement du moteur refusé par GitHub", rep.status, (await rep.text()).slice(0, 300));
    return { lance: false, raison: `GitHub ${rep.status}` };
  }
  return { lance: true };
}
