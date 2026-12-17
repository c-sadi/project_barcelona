"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, History, RotateCcw } from "lucide-react";
import { Spinner } from "@/components/Common";
import { StylePreview } from "@/components/styles/StylePreview";
import { StyleSettings } from "@/components/styles/StyleSettings";
import { StyleTemplates } from "@/components/styles/StyleTemplates";
import { listVersions, type StyleVersion } from "@/lib/brandStyle";
import { useStore } from "@/lib/store";
import { DEFAULT_STYLE, StyleV2 } from "@/lib/styleV2";
import { cn, timeAgo } from "@/lib/utils";

/**
 * Éditeur du style de sous-titres d'un client, affiché dans la fenêtre d'import.
 * Modèles de départ, réglages façon Submagic, aperçu 9:16 en direct et versions précédentes.
 */
export function StyleEditor({
  clientName,
  initial,
  styleId,
  background,
  saveLabel,
  notice,
  backLabel = "Retour à l'import",
  showTemplates = true,
  onBack,
  onSave,
}: {
  clientName: string;
  initial: StyleV2;
  /** Ligne `styles` du client (pour l'historique), null si pas encore enregistré */
  styleId: string | null;
  background?: string | null;
  saveLabel: string;
  notice?: string | null;
  backLabel?: string;
  /** Tuiles « Modèles » en haut de l'éditeur (masquées quand on modifie un modèle) */
  showTemplates?: boolean;
  onBack: () => void;
  onSave: (s: StyleV2) => Promise<boolean> | boolean;
}) {
  const { userById, toast } = useStore();
  const [s, setS] = useState<StyleV2>(initial);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [versions, setVersions] = useState<StyleVersion[] | null>(null);
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);

  useEffect(() => {
    if (!showHistory || !styleId) return;
    let alive = true;
    listVersions(styleId).then((v) => alive && setVersions(v));
    return () => {
      alive = false;
    };
  }, [showHistory, styleId]);

  const set = <K extends keyof StyleV2>(k: K, patch: unknown) =>
    setS((cur) => ({ ...cur, [k]: patch !== null && typeof patch === "object" ? { ...(cur[k] as object), ...(patch as object) } : patch }));

  const save = async () => {
    const parsed = StyleV2.safeParse(s);
    if (!parsed.success) return toast(`Style invalide : ${parsed.error.issues[0]?.message ?? "valeur incorrecte"}`, true);
    setBusy(true);
    const ok = await onSave(parsed.data);
    setBusy(false);
    if (!ok) return;
  };

  const back = () => {
    if (dirty && !window.confirm("Abandonner les modifications du style ?")) return;
    onBack();
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-col gap-5 p-4 sm:p-6 md:flex-row">
        {/* Réglages */}
        <div className="min-w-0 flex-1">
          {notice && <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-200">{notice}</p>}

          {showTemplates && <StyleTemplates current={s} onApply={setS} background={background} />}

          <StyleSettings s={s} set={set as never} disabled={busy} />
        </div>

        {/* Aperçu et versions */}
        <aside className="md:sticky md:top-4 md:self-start">
          <div className="flex flex-col items-center gap-3">
            <StylePreview style={s} background={background} width={250} />
            <p className="w-[250px] text-center text-[11.5px] leading-snug text-ink-faint">
              Aperçu approximatif : le rendu final est fait par le robot.
            </p>
            <div className="flex w-[250px] gap-2">
              <button
                type="button"
                onClick={() => setS(DEFAULT_STYLE)}
                className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong text-[12.5px] font-semibold text-ink-soft hover:text-ink"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Réinitialiser
              </button>
              {styleId && (
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className={cn(
                    "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[12.5px] font-semibold text-ink-soft hover:text-ink",
                    showHistory ? "border-white" : "border-line-strong",
                  )}
                >
                  <History className="h-3.5 w-3.5" /> Versions
                </button>
              )}
            </div>
            {showHistory && styleId && (
              <div className="w-[250px] rounded-xl border border-line-strong p-2">
                {!versions ? (
                  <div className="grid h-16 place-items-center"><Spinner /></div>
                ) : versions.length === 0 ? (
                  <p className="p-2 text-[12.5px] text-ink-faint">Aucune version.</p>
                ) : (
                  <ul className="thin-scroll max-h-48 space-y-0.5 overflow-auto">
                    {versions.map((v, i) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-white/5">
                        <span className="min-w-0 truncate">
                          {i === 0 ? "Version actuelle" : new Date(v.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                          <span className="block truncate text-[11px] text-ink-faint">
                            {timeAgo(v.created_at)}{v.created_by ? ` · ${userById(v.created_by)?.name ?? ""}` : ""}
                          </span>
                        </span>
                        {i > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const r = StyleV2.safeParse(v.data);
                              if (!r.success) return toast("Cette version ne peut pas être relue.", true);
                              setS(r.data);
                              toast("Version chargée : enregistrez pour la garder.");
                            }}
                            className="shrink-0 rounded-md border border-line-strong px-2 py-1 text-[11.5px] font-semibold text-ink-soft hover:text-ink"
                          >
                            Restaurer
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-line bg-surface px-4 py-4 sm:px-6">
        <button type="button" onClick={back} disabled={busy} className="flex h-10 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-ink-soft hover:bg-surface-2 disabled:opacity-40">
          <ArrowLeft className="h-4 w-4" /> {backLabel}
        </button>
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30"
        >
          {busy && <Spinner className="h-4 w-4 border-black/20 border-t-black" />}
          {saveLabel}
        </button>
      </div>
      <span className="sr-only">Style de {clientName}</span>
    </div>
  );
}
