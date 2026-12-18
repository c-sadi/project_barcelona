"use client";

import { useEffect, useState } from "react";
import { Check, CircleCheck, ClipboardCopy, Download, ExternalLink, Instagram, Linkedin, Music2, X, Youtube } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useStore } from "@/lib/store";
import type { Asset, Reseau as ReseauId } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Publier une vidéo approuvée sur un réseau social, sans connexion de compte ni clé :
 * 1. télécharger la vidéo finale, 2. copier le texte de la publication, 3. ouvrir la page d'envoi du réseau.
 * La personne dépose le fichier et colle le texte : elle garde la main sur ce qui est publié.
 * 4. « Marquer comme publiée » (lien facultatif) : le site s'en souvient (table publications).
 */
type Reseau = { id: ReseauId; nom: string; icone: typeof Youtube; url: string; limite: number; conseil: string };

const RESEAUX: Reseau[] = [
  { id: "youtube", nom: "YouTube Shorts", icone: Youtube, url: "https://www.youtube.com/upload", limite: 100,
    conseil: "YouTube ouvre l'envoi de vidéo : déposez le fichier, puis collez le texte dans « Titre » (100 caractères max). Une vidéo verticale de moins de 3 minutes devient un Short." },
  { id: "tiktok", nom: "TikTok", icone: Music2, url: "https://www.tiktok.com/tiktokstudio/upload", limite: 2200,
    conseil: "TikTok Studio s'ouvre : déposez le fichier, puis collez le texte dans la description." },
  { id: "instagram", nom: "Instagram Reels", icone: Instagram, url: "https://www.instagram.com/", limite: 2200,
    conseil: "Sur Instagram, cliquez sur « Créer » (+), déposez le fichier, choisissez « Reel », puis collez le texte en légende." },
  { id: "linkedin", nom: "LinkedIn", icone: Linkedin, url: "https://www.linkedin.com/feed/?shareActive=true", limite: 3000,
    conseil: "LinkedIn ouvre une nouvelle publication : collez le texte, puis ajoutez la vidéo avec l'icône « Média »." },
];

export function PublishModal({ open, onClose, asset, version }: { open: boolean; onClose: () => void; asset: Asset; version: number }) {
  const { downloadVersion, toast, markPublished, removePublication, userById, me, can } = useStore();
  const [lien, setLien] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [reseau, setReseau] = useState<Reseau>(RESEAUX[0]);
  const [texte, setTexte] = useState(asset.title);
  const [faits, setFaits] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (open) { setTexte(asset.title); setFaits({}); setLien(""); }
  }, [open, asset.title]);

  const marquer = (etape: string) => setFaits((f) => ({ ...f, [`${reseau.id}-${etape}`]: true }));
  const fait = (etape: string) => !!faits[`${reseau.id}-${etape}`];
  const trop = texte.length > reseau.limite;
  const lienValide = !lien.trim() || /^https:\/\/\S+$/i.test(lien.trim());
  const nomReseau = (id: string) => RESEAUX.find((r) => r.id === id)?.nom ?? id;

  const marquerPubliee = async () => {
    if (!lienValide) return toast("Le lien doit commencer par https://", true);
    setEnvoi(true);
    const ok = await markPublished(asset.id, version, reseau.id, lien.trim() || null);
    setEnvoi(false);
    if (ok) { setLien(""); toast(`Publication sur ${reseau.nom} enregistrée`); }
  };

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(texte);
      marquer("texte");
      toast("Texte copié");
    } catch {
      toast("Copie impossible : sélectionnez le texte et copiez-le à la main", true);
    }
  };

  const etapes = [
    { cle: "fichier", titre: `Télécharger la vidéo (V${version})`, icone: Download,
      action: async () => { await downloadVersion(asset.id, version); marquer("fichier"); } },
    { cle: "texte", titre: "Copier le texte", icone: ClipboardCopy, action: copier },
    { cle: "ouvrir", titre: `Ouvrir ${reseau.nom}`, icone: ExternalLink,
      action: () => { window.open(reseau.url, "_blank", "noopener,noreferrer"); marquer("ouvrir"); } },
  ];

  return (
    <Modal open={open} onClose={onClose} title={`Publier « ${asset.title} »`} subtitle={`V${version} approuvée · ${asset.brandName}`} className="max-w-[600px]">
      <div className="space-y-5 p-6">
        <div>
          <label className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-faint">Réseau</label>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Réseau">
            {RESEAUX.map((r) => (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={reseau.id === r.id}
                onClick={() => setReseau(r)}
                className={cn("flex h-16 flex-col items-center justify-center gap-1 rounded-lg border text-[12px] font-semibold",
                  reseau.id === r.id ? "border-white bg-white/5 text-ink" : "border-line-strong text-ink-muted hover:border-white/50")}
              >
                <r.icone className="h-5 w-5" /> {r.nom}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="texte-publication" className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-faint">Texte de la publication</label>
          <textarea
            id="texte-publication"
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            rows={4}
            className="mt-1.5 w-full resize-y rounded-lg bg-surface-2 px-3 py-2.5 text-[13px] text-ink outline-none focus:ring-1 focus:ring-white/40"
            placeholder="Titre, description, #hashtags…"
          />
          <p className={cn("mt-1 text-right text-xs", trop ? "font-semibold text-red-400" : "text-ink-faint")}>
            {texte.length} / {reseau.limite}{trop ? ` : trop long pour ${reseau.nom}` : ""}
          </p>
        </div>

        <ol className="space-y-2">
          {etapes.map((e, i) => (
            <li key={e.cle}>
              <button
                onClick={e.action}
                className="flex h-11 w-full items-center gap-3 rounded-lg border border-line-strong px-3.5 text-left text-[13px] font-semibold text-ink hover:bg-surface-3"
              >
                <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold",
                  fait(e.cle) ? "bg-emerald-500 text-black" : "bg-surface-3 text-ink")}>
                  {fait(e.cle) ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                </span>
                <e.icone className="h-4 w-4 text-ink-muted" />
                {e.titre}
              </button>
            </li>
          ))}
        </ol>

        <p className="rounded-lg bg-surface-2 p-3 text-[12.5px] leading-relaxed text-ink-muted">{reseau.conseil}</p>

        <div className="border-t border-line pt-4">
          <label htmlFor="lien-publication" className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-faint">
            4. Une fois publiée sur {reseau.nom}
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="lien-publication"
              value={lien}
              onChange={(e) => setLien(e.target.value)}
              placeholder="Lien de la publication (facultatif), https://…"
              className={cn("h-10 min-w-0 flex-1 rounded-lg bg-surface-2 px-3 text-[13px] text-ink outline-none focus:ring-1 focus:ring-white/40",
                !lienValide && "ring-1 ring-red-400")}
            />
            <button
              onClick={marquerPubliee}
              disabled={envoi || !lienValide}
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3.5 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-40"
            >
              <CircleCheck className="h-4 w-4" /> Marquer comme publiée
            </button>
          </div>
        </div>

        {asset.publications.length > 0 && (
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-faint">Déjà publiée</p>
            <ul className="mt-1.5 space-y-1.5">
              {asset.publications.map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-ink-soft">
                  <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-semibold text-ink">{nomReseau(p.reseau)}</span>
                    {` · V${p.version} · ${new Date(p.at).toLocaleDateString("fr-FR")}`}
                    {p.by ? ` · ${userById(p.by).name}` : ""}
                  </span>
                  {p.lien && (
                    <a href={p.lien} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1 font-semibold text-ink hover:underline">
                      Voir <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {(p.by === me?.id || can("approve")) && (
                    <button onClick={() => removePublication(p.id)} className="rounded-md p-1 text-ink-muted hover:bg-surface-3 hover:text-ink" aria-label={`Retirer la publication ${nomReseau(p.reseau)}`}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="flex justify-end border-t border-line px-6 py-4">
        <button onClick={onClose} className="h-9 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover">Terminé</button>
      </div>
    </Modal>
  );
}
