"use client";

import { useEffect, useState } from "react";
import { Check, ClipboardCopy, Download, ExternalLink, Instagram, Linkedin, Music2, Youtube } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useStore } from "@/lib/store";
import type { Asset } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Publier une vidéo approuvée sur un réseau social, sans connexion de compte ni clé :
 * 1. télécharger la vidéo finale, 2. copier le texte de la publication, 3. ouvrir la page d'envoi du réseau.
 * La personne dépose le fichier et colle le texte : elle garde la main sur ce qui est publié.
 */
type Reseau = { id: string; nom: string; icone: typeof Youtube; url: string; limite: number; conseil: string };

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
  const { downloadVersion, toast } = useStore();
  const [reseau, setReseau] = useState<Reseau>(RESEAUX[0]);
  const [texte, setTexte] = useState(asset.title);
  const [faits, setFaits] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (open) { setTexte(asset.title); setFaits({}); }
  }, [open, asset.title]);

  const marquer = (etape: string) => setFaits((f) => ({ ...f, [`${reseau.id}-${etape}`]: true }));
  const fait = (etape: string) => !!faits[`${reseau.id}-${etape}`];
  const trop = texte.length > reseau.limite;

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
      </div>
      <div className="flex justify-end border-t border-line px-6 py-4">
        <button onClick={onClose} className="h-9 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover">Terminé</button>
      </div>
    </Modal>
  );
}
