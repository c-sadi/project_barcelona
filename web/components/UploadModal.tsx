"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, FileVideo, Plus, SlidersHorizontal, UploadCloud, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { MAX_UPLOAD_BYTES, supabase } from "@/lib/supabase";
import { cn, formatBytes } from "@/lib/utils";
import { loadBrandStyle, saveBrandStyle, type BrandStyle } from "@/lib/brandStyle";
import { DEFAULT_STYLE, type StyleV2 } from "@/lib/styleV2";
import { StyleEditor } from "./styles/StyleEditor";
import { StylePreview } from "./styles/StylePreview";
import { Spinner } from "./Common";
import { Modal } from "./Modal";

type Options = { brandId?: string; campaign?: string | null; assetId?: string };
const UploadCtx = createContext<{ open: (o?: Options) => void } | null>(null);

export function useUpload() {
  const c = useContext(UploadCtx);
  if (!c) throw new Error("useUpload doit être utilisé dans <UploadProvider>");
  return c;
}

export function UploadProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<Options | null>(null);
  const api = useMemo(() => ({ open: (o: Options = {}) => setOpts(o) }), []);
  return (
    <UploadCtx.Provider value={api}>
      {children}
      {opts && <UploadModal options={opts} onClose={() => setOpts(null)} />}
    </UploadCtx.Provider>
  );
}

const NEW_BRAND = "__new__";
const field = "h-10 w-full rounded-lg border border-line-strong bg-surface-2 px-3 text-[13.5px] text-ink outline-none placeholder:text-ink-faint focus:border-white";
const labelCls = "mb-1.5 block text-[12px] font-bold uppercase tracking-[0.06em] text-ink-muted";

function UploadModal({ options, onClose }: { options: Options; onClose: () => void }) {
  const router = useRouter();
  const { brands, assets, folders, createBrand, createVideo, addVersion, toast, can, usage } = useStore();
  const editsLeft = usage && usage.style_edits !== null ? Math.max(0, usage.style_edits - usage.style_edits_used) : null;
  const versionOf = options.assetId ? assets.find((a) => a.id === options.assetId) : undefined;

  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [brandId, setBrandId] = useState(options.brandId ?? "");
  const [newBrand, setNewBrand] = useState("");
  const [newStyle, setNewStyle] = useState<StyleV2>(DEFAULT_STYLE);
  // Éditeur de style ouvert : pour le nouveau client, ou pour un client existant (style chargé depuis la base)
  const [editing, setEditing] = useState<null | { kind: "new" } | { kind: "brand"; id: string; name: string; data: BrandStyle | null }>(null);
  const canStyle = can("editStyle");
  const [campaign, setCampaign] = useState(options.campaign ?? "");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const campaigns = useMemo(
    // Dossiers projets du workspace (créés vides ou déjà utilisés par des vidéos)
    () => folders.filter((f) => f.brandId === brandId && f.campaign).map((f) => f.name),
    [folders, brandId]
  );

  useEffect(() => {
    if (file && !title) setTitle(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim());
  }, [file, title]);

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    setError(null);
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|m4v|webm)$/i.test(f.name)) return setError("Ce fichier n'est pas une vidéo (MP4, MOV ou WebM).");
    if (f.size > MAX_UPLOAD_BYTES) return setError(`Fichier trop lourd (${formatBytes(f.size)}). La limite est de 50 Mo par vidéo : exportez une version allégée (H.264, 1080p).`);
    setFile(f);
  };

  const busy = progress !== null && !doneId && !error;
  // Offre : nombre de vidéos en stock, hors archives (une nouvelle version ne compte pas)
  const quotaFull = !versionOf && !!usage && usage.videos !== null && usage.videos_used >= usage.videos;
  const canSubmit = !quotaFull && !!file && !busy && (versionOf ? true : !!title.trim() && (brandId === NEW_BRAND ? !!newBrand.trim() : !!brandId));

  const submit = async () => {
    if (!file || !canSubmit) return;
    setError(null);
    setProgress(0);
    try {
      if (versionOf) {
        const n = await addVersion({ assetId: versionOf.id, file, note: note.trim() || null, onProgress: setProgress });
        toast(`V${n} importée`);
        setDoneId(versionOf.id);
        return;
      }
      let bId = brandId;
      if (brandId === NEW_BRAND) {
        const b = await createBrand(newBrand, newStyle);
        if (!b) throw new Error("Impossible de créer le client.");
        bId = b.id;
      }
      const id = await createVideo({ brandId: bId, campaign: campaign.trim() || null, title, file, onProgress: setProgress });
      toast("Vidéo importée");
      setDoneId(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "L'import a échoué.");
      setProgress(null);
    }
  };

  const close = () => {
    if (busy) return;
    if (editing) return setEditing(null);
    onClose();
  };

  // État de la recopie du style vers le robot (affiché pour savoir si les prochaines vidéos auront le nouveau style)
  const [syncState, setSyncState] = useState<string | null>(null);
  useEffect(() => {
    setSyncState(null);
    if (!brandId || brandId === NEW_BRAND) return;
    let alive = true;
    supabase.from("brands").select("style_sync").eq("id", brandId).maybeSingle().then(({ data }) => {
      if (alive) setSyncState((data?.style_sync as string | null) ?? null);
    });
    return () => {
      alive = false;
    };
  }, [brandId, editing]);

  const thumbOf = (id: string) => assets.find((a) => a.brandId === id && a.thumb)?.thumb ?? null;
  const openBrandStyle = async (id: string, name: string) => {
    setEditing({ kind: "brand", id, name, data: null });
    const data = await loadBrandStyle(id);
    if (!data) {
      toast("Impossible de charger le style de ce client.", true);
      return setEditing(null);
    }
    setEditing((e) => (e && e.kind === "brand" && e.id === id ? { ...e, data } : e));
  };

  if (editing) {
    const isNew = editing.kind === "new";
    const name = isNew ? newBrand.trim() || "Nouveau client" : editing.name;
    const data = isNew ? null : editing.data;
    return (
      <Modal
        open
        onClose={close}
        title={`Style des sous-titres · ${name}`}
        subtitle="Appliqué automatiquement à toutes les vidéos de ce client."
        className="max-w-[980px]"
      >
        {!isNew && !data ? (
          <div className="grid h-64 place-items-center"><Spinner /></div>
        ) : (
          <StyleEditor
            clientName={name}
            initial={isNew ? newStyle : data!.style}
            styleId={isNew ? null : data!.styleId}
            background={isNew ? null : thumbOf(editing.id)}
            saveLabel={isNew ? "Utiliser ce style" : "Enregistrer le style"}
            notice={
              isNew || data!.source === "editeur"
                ? null
                : data!.source === "ancien"
                  ? "Ce style a été repris du robot : vérifiez les réglages avant d'enregistrer."
                  : "Le style actuel de ce client est géré directement par le robot et n'est pas visible ici : l'éditeur part d'un style par défaut. En enregistrant, il remplacera le style du robot."
            }
            onBack={() => setEditing(null)}
            onSave={async (st) => {
              if (isNew) {
                setNewStyle(st);
                setEditing(null);
                return true;
              }
              const err = await saveBrandStyle(editing.id, st);
              if (err) {
                toast(err, true);
                return false;
              }
              toast(`Style de ${name} enregistré et appliqué : les prochaines vidéos et celles en attente de validation passent au nouveau style. Les vidéos en cours ou approuvées ne changent pas.`);
              setEditing(null);
              return true;
            }}
          />
        )}
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={close}
      title={versionOf ? "Importer une nouvelle version" : "Importer une vidéo"}
      subtitle={versionOf ? `${versionOf.title} · deviendra la V${(versionOf.versions.at(-1)?.v ?? 0) + 1}` : "La vidéo sera rangée dans le workspace du client choisi."}
      className="max-w-[580px]"
    >
      <div className="space-y-5 p-4 sm:p-6">
        {/* Fichier */}
        {file ? (
          <div className="flex items-center gap-3 rounded-xl border border-line-strong bg-surface-2 px-4 py-3">
            <FileVideo className="h-6 w-6 shrink-0 text-ink-muted" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold text-ink">{file.name}</p>
              <p className="text-xs text-ink-muted">{formatBytes(file.size)}</p>
            </div>
            {!busy && !doneId && (
              <button onClick={() => { setFile(null); setTitle(""); }} className="rounded-md p-1 text-ink-muted hover:bg-surface-3 hover:text-ink" aria-label="Retirer">
                <X className="h-4 w-4" />
              </button>
            )}
            {doneId && <CheckCircle2 className="h-5 w-5 text-white" />}
          </div>
        ) : (
          <button
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
            className={cn(
              "flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed py-9 transition-colors",
              drag ? "border-white bg-surface-2" : "border-line-strong hover:border-ink-faint"
            )}
          >
            <UploadCloud className="h-8 w-8 text-white" />
            <p className="mt-3 text-[14px] font-bold text-ink">Glissez votre vidéo ici</p>
            <p className="mt-1 text-[12.5px] text-ink-muted">ou cliquez pour parcourir · MP4, MOV, WebM · 50 Mo max.</p>
          </button>
        )}
        <input ref={input} type="file" accept="video/*,.mov,.mp4,.m4v,.webm" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />

        {versionOf ? (
          <div>
            <label className={labelCls} htmlFor="note">Ce qui a changé (facultatif)</label>
            <input id="note" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy || !!doneId} placeholder="Ex. : corrections client intégrées, nouvel étalonnage…" className={field} />
          </div>
        ) : (
          <>
            {/* Client */}
            <div>
              <p className={labelCls}>Client</p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {brands.map((b) => {
                  const active = brandId === b.id;
                  return (
                    <div key={b.id} className="relative">
                      <button
                        type="button"
                        disabled={busy || !!doneId}
                        onClick={() => { setBrandId(b.id); setCampaign(options.brandId === b.id ? options.campaign ?? "" : ""); }}
                        aria-pressed={active}
                        className={cn(
                          "flex h-[72px] w-full items-center justify-center rounded-xl bg-surface-3 px-9 text-center text-[15px] font-extrabold text-white transition [text-shadow:0_1px_3px_rgba(0,0,0,.55)]",
                          active ? "ring-2 ring-white ring-offset-2 ring-offset-surface" : "hover:bg-[#2c2c2c]"
                        )}
                      >
                        <span className="line-clamp-2">{b.name}</span>
                      </button>
                      {active && canStyle && (
                        <button
                          type="button"
                          disabled={busy || !!doneId}
                          onClick={() => openBrandStyle(b.id, b.name)}
                          title="Personnaliser le style des sous-titres"
                          aria-label={`Personnaliser le style des sous-titres de ${b.name}`}
                          className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-lg bg-white text-black shadow-lg hover:bg-accent-hover disabled:opacity-40"
                        >
                          <SlidersHorizontal className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
                {can("createWorkspace") && (
                  <button
                    type="button"
                    disabled={busy || !!doneId}
                    onClick={() => setBrandId(NEW_BRAND)}
                    className={cn(
                      "flex h-[68px] items-center justify-center gap-1.5 rounded-xl border-2 border-dashed text-[13px] font-bold transition-colors",
                      brandId === NEW_BRAND ? "border-white text-white" : "border-line-strong text-ink-muted hover:text-ink"
                    )}
                  >
                    <Plus className="h-4 w-4" /> Nouveau client
                  </button>
                )}
              </div>
              {brandId !== NEW_BRAND && brandId && canStyle && (
                <div className="mt-3 flex items-center gap-3 rounded-xl border border-line-strong bg-surface-2/40 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-bold text-ink">Style des sous-titres de {brands.find((b) => b.id === brandId)?.name}</p>
                    <p className="text-[12px] text-ink-muted">Déjà enregistré pour ce client. Vous pouvez le modifier avant d&apos;importer.</p>
                    {syncState === "update_pending" && (
                      <p className="text-[12px] font-semibold text-[#f4bb63]">
                        Nouveau style en cours de transmission au robot (quelques secondes).
                      </p>
                    )}
                    {editsLeft !== null && (
                      <p className={cn("text-[12px] font-semibold", editsLeft ? "text-ink-soft" : "text-red-400")}>
                        Offre Créateur : {editsLeft} modification{editsLeft > 1 ? "s" : ""} restante{editsLeft > 1 ? "s" : ""} ce mois-ci.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busy || !!doneId}
                    onClick={() => openBrandStyle(brandId, brands.find((b) => b.id === brandId)?.name ?? "")}
                    className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-[12.5px] font-bold text-black hover:bg-accent-hover disabled:opacity-40"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Modifier le style
                  </button>
                </div>
              )}
              {brandId === NEW_BRAND && (
                <div className="mt-3 space-y-3 rounded-xl border border-line-strong bg-surface-2/40 p-3">
                  <input autoFocus value={newBrand} onChange={(e) => setNewBrand(e.target.value)} disabled={busy || !!doneId} placeholder="Nom du client (ex. : Decathlon)" className={field} aria-label="Nom du nouveau client" />
                  <div className="flex items-center gap-3">
                    <StylePreview style={newStyle} width={54} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-ink">Style des sous-titres</p>
                      <p className="text-[12px] text-ink-muted">Appliqué automatiquement à toutes les vidéos de ce client. Modifiable ensuite.</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || !!doneId}
                      onClick={() => setEditing({ kind: "new" })}
                      className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-[12.5px] font-bold text-black hover:bg-accent-hover disabled:opacity-40"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" /> Personnaliser
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="title">Titre</label>
                <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy || !!doneId} placeholder="IDEE 12 - Forvis Mazars" className={field} />
              </div>
              <div>
                <label className={labelCls} htmlFor="campaign">Projet <span className="normal-case tracking-normal text-ink-faint">(facultatif)</span></label>
                <input id="campaign" list="campaigns" value={campaign} onChange={(e) => setCampaign(e.target.value)} disabled={busy || !!doneId} placeholder="Ex. : Salve 3" className={field} />
                <datalist id="campaigns">{campaigns.map((c) => <option key={c} value={c} />)}</datalist>
              </div>
            </div>
          </>
        )}

        {progress !== null && !error && (
          <div>
            <div className="flex justify-between text-[12.5px] font-semibold">
              <span className="text-ink-soft">{doneId ? "Import terminé" : progress >= 1 ? "Finalisation…" : "Envoi en cours…"}</span>
              <span className="tabular-nums text-ink-muted">{Math.round(progress * 100)} %</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-white transition-all" style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
        )}

        {error && (
          <p className="flex items-start gap-2 rounded-lg bg-[#3a1512] px-3 py-2.5 text-[13px] font-medium text-[#ffb4a8]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </p>
        )}
      </div>

      {quotaFull && !doneId && (
        <p className="border-t border-line bg-red-500/10 px-4 py-3 text-[12.5px] font-semibold text-red-300 sm:px-6" role="alert">
          Quota atteint : {usage!.videos} vidéos, le maximum de votre offre. Archivez les vidéos en attente du client ou supprimez-en pour en ajouter. Vous pouvez encore ajouter des versions aux vidéos existantes.
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-line px-4 py-4 sm:px-6">
        {doneId ? (
          <>
            <button onClick={onClose} className="h-10 rounded-lg px-4 text-[13px] font-semibold text-ink-soft hover:bg-surface-2">Fermer</button>
            <button
              onClick={() => { onClose(); router.push(`/review/${doneId}`); }}
              className="h-10 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover"
            >
              Ouvrir la vidéo
            </button>
          </>
        ) : (
          <>
            <button onClick={close} disabled={busy} className="h-10 rounded-lg px-4 text-[13px] font-semibold text-ink-soft hover:bg-surface-2 disabled:opacity-40">Annuler</button>
            <button
              onClick={submit}
              disabled={!canSubmit}
              className="flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30"
            >
              {busy && <Spinner className="h-4 w-4 border-black/20 border-t-black" />}
              {versionOf ? "Importer la version" : "Importer"}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
