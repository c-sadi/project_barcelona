"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Screen } from "@/components/AuthGate";
import { Spinner } from "@/components/Common";
import { Logo } from "@/components/Logo";

/** Marque sans style : l'équipe choisit la suite (lien reçu par e-mail, remplace le formulaire de n8n). */
type Info = { titre: string; video_id: string; marque: string | null; action: string | null; nom: string | null };

const champ = "mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface px-4 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:border-white";

export default function MarquePage({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = use(params);
  const [info, setInfo] = useState<Info | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choix, setChoix] = useState<"continuer" | "creer" | "arreter">("continuer");
  const [nom, setNom] = useState("");
  const [alias, setAlias] = useState("");
  const [couleur, setCouleur] = useState("#ffffff");
  const [occupe, setOccupe] = useState(false);
  const [fait, setFait] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/marque?jeton=${encodeURIComponent(jeton)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Lien inutilisable.");
        setInfo(j);
        setNom(j.marque ?? "");
      })
      .catch((e: Error) => setErreur(e.message));
  }, [jeton]);

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault();
    setOccupe(true);
    setErreur(null);
    const r = await fetch("/api/marque", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jeton, action: choix, nom, alias, couleur }),
    });
    const j = await r.json().catch(() => ({}));
    setOccupe(false);
    if (!r.ok) return setErreur(j.error ?? "Réponse non enregistrée.");
    setFait(j.action === "arreter" ? "Génération arrêtée : la vidéo reste sur Oncue, sans sous-titres."
      : j.action === "creer" ? "Style créé : le sous-titrage démarre dans quelques instants."
      : "Style par défaut retenu : le sous-titrage démarre dans quelques instants.");
  };

  return (
    <Screen>
      <Logo className="h-10" />
      <div className="mt-8 w-full max-w-[440px] rounded-card bg-surface p-6 shadow-card">
        <h1 className="text-[17px] font-bold">Marque non reconnue</h1>
        {!info && !erreur && <div className="mt-6 flex justify-center"><Spinner /></div>}
        {info && (
          <p className="mt-2 text-[13.5px] text-ink-soft">
            La vidéo <b>{info.titre}</b>{info.marque ? <> ({info.marque})</> : null} n’a pas de style de sous-titres enregistré.
            Le traitement est en pause.
          </p>
        )}
        {info?.action && !fait && <p className="mt-4 text-[13.5px] font-semibold text-emerald-300">Une réponse a déjà été donnée.</p>}
        {fait && <p className="mt-4 text-[13.5px] font-semibold text-emerald-300" role="status">{fait}</p>}
        {info && !info.action && !fait && (
          <form onSubmit={envoyer} className="mt-5 space-y-3 text-[13.5px]">
            {([
              ["continuer", "Continuer avec le style par défaut", "Sous-titres en blanc, police Inter, sans identité de marque."],
              ["creer", "Créer un style pour cette marque", "À partir du style par défaut, affinable ensuite dans l’éditeur de style."],
              ["arreter", "Arrêter la génération", "Rien n’est lancé, la vidéo reste sur Oncue."],
            ] as const).map(([v, titre, aide]) => (
              <label key={v} className="flex cursor-pointer gap-3 rounded-lg border border-line-strong p-3 has-[:checked]:border-white">
                <input type="radio" name="choix" value={v} checked={choix === v} onChange={() => setChoix(v)} className="mt-1" />
                <span><span className="font-semibold">{titre}</span><br /><span className="text-ink-muted">{aide}</span></span>
              </label>
            ))}
            {choix === "creer" && (
              <div className="space-y-3 pt-1">
                <div><label className="text-[12px] font-semibold text-ink-muted">Nom de la marque</label>
                  <input className={champ} value={nom} onChange={(e) => setNom(e.target.value)} maxLength={80} required /></div>
                <div><label className="text-[12px] font-semibold text-ink-muted">Autres écritures (séparées par des virgules)</label>
                  <input className={champ} value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="ex. cgi, c.g.i" /></div>
                <div><label className="text-[12px] font-semibold text-ink-muted">Couleur des mots clés</label>
                  <input type="color" className="mt-1.5 block h-11 w-20 rounded-lg border border-line-strong bg-surface" value={couleur} onChange={(e) => setCouleur(e.target.value)} /></div>
              </div>
            )}
            {erreur && <p className="text-[13px] font-semibold text-[#ff8a8e]" role="alert">{erreur}</p>}
            <button disabled={occupe} className="flex h-11 w-full items-center justify-center rounded-lg bg-white text-[14px] font-bold text-black hover:bg-accent-hover disabled:opacity-60">
              {occupe ? <Spinner className="h-4 w-4 border-black/20 border-t-black" /> : "Valider"}
            </button>
          </form>
        )}
        {erreur && !info && <p className="mt-4 text-[13px] font-semibold text-[#ff8a8e]" role="alert">{erreur}</p>}
        {info && <Link href={`/review/${info.video_id}`} className="mt-5 block text-center text-[12.5px] font-semibold text-ink-muted hover:text-ink">Voir la vidéo</Link>}
      </div>
    </Screen>
  );
}
