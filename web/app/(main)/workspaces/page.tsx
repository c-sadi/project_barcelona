"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, ArrowDownAZ, BookA, Check, Palette, ChevronDown, FolderInput, FolderPlus, PanelLeft, Pencil, Search, SlidersHorizontal, Trash2, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { AssetCard, AssetTable, FolderCard } from "@/components/AssetCard";
import { EmptyState, Spinner, ViewToggle } from "@/components/Common";
import { Dropdown, MenuItem } from "@/components/Dropdown";
import { FolderTree } from "@/components/FolderTree";
import { Modal } from "@/components/Modal";
import { StylesManager } from "@/components/styles/StylesManager";
import { useUpload } from "@/components/UploadModal";
import { ROOT_ID, STATUS_META, STATUS_ORDER } from "@/lib/data";
import { useStore } from "@/lib/store";
import type { Status } from "@/lib/types";
import { brandFolderId, campaignFolderId, childFolders, cn, descendantIds, folderById, folderPath } from "@/lib/utils";

type Sort = "az" | "za" | "recent";
const SORT_LABEL: Record<Sort, string> = { az: "A-Z", za: "Z-A", recent: "Récents" };
// Taille des vignettes : de la plus petite (0) à la plus grande (3), adaptée à la largeur de l'écran
const COLS = [
  "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6",
  "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5",
  "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4",
  "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
];
const isSmallScreen = () => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;

export default function ProjectsPage() {
  return (
    <Suspense>
      <ProjectsView />
    </Suspense>
  );
}

function ProjectsView() {
  const params = useSearchParams();
  const folderId = params.get("f") ?? ROOT_ID;
  const { assets, folders, loading, setStatus, toast, can, role, moveVideos, archiveVideos } = useStore();
  const router = useRouter();
  const canSelect = can("setStatus");
  const upload = useUpload();

  const [showTree, setShowTree] = useState(true);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("az");
  const [status, setStatusFilter] = useState<Status | "all">("all");
  const [zoom, setZoom] = useState(2);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [brandOpen, setBrandOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [stylesOpen, setStylesOpen] = useState(false);
  // Dossier projet : création (dans un workspace) ou renommage (dans un dossier)
  const [projectModal, setProjectModal] = useState<"create" | "rename" | null>(null);

  useEffect(() => {
    setSelected(new Set());
    setQuery("");
    if (isSmallScreen()) setShowTree(false); // sur mobile/tablette, l'arborescence se referme après un choix
  }, [folderId]);

  const current = folderById(folders, folderId);
  // Racine d'un workspace client (ni dossier projet, ni Archives)
  const atBrand = !!current && !current.campaign && !current.archive;
  const path = folderPath(folders, folderId);
  const q = query.trim().toLowerCase();

  const subFolders = useMemo(() => {
    const list = childFolders(folders, folderId).filter((f) => !q || f.name.toLowerCase().includes(q));
    const sorted = sort === "za" ? [...list].reverse() : list;
    // « Archives » toujours en dernier
    return [...sorted.filter((f) => !f.archive), ...sorted.filter((f) => f.archive)];
  }, [folders, folderId, q, sort]);

  const items = useMemo(() => {
    const scope = q || folderId === ROOT_ID ? (folderId === ROOT_ID ? null : descendantIds(folders, folderId)) : [folderId];
    const list = assets.filter(
      (a) =>
        (folderId === ROOT_ID ? !!q : true) &&
        (!scope || scope.includes(a.folderId)) &&
        (!q || a.title.toLowerCase().includes(q)) &&
        (status === "all" || a.status === status)
    );
    return list.sort((a, b) =>
      sort === "recent" ? b.updatedAt.localeCompare(a.updatedAt) : (sort === "az" ? 1 : -1) * a.title.localeCompare(b.title, "fr", { numeric: true })
    );
  }, [assets, folders, folderId, q, status, sort]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const allSelected = items.length > 0 && items.every((a) => selected.has(a.id));
  // Ranger la sélection : possible si toutes les vidéos choisies sont du même workspace
  const selBrands = [...new Set(assets.filter((a) => selected.has(a.id)).map((a) => a.brandId))];
  const moveTargets = selBrands.length === 1 ? folders.filter((f) => f.brandId === selBrands[0] && !f.archive) : [];
  const selAssets = assets.filter((a) => selected.has(a.id));
  // Archiver : vidéos pas encore validées ; les vidéos déjà archivées peuvent être remises dans leur workspace
  const canArchive = selAssets.some((a) => !a.archivedAt && a.status !== "approved");
  const canUnarchive = selAssets.some((a) => a.archivedAt);
  const openUpload = () => upload.open(current && !current.archive ? { brandId: current.brandId, campaign: current.campaign } : current ? { brandId: current.brandId } : {});

  if (loading) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <Spinner className="h-6 w-6" />
      </main>
    );
  }

  return (
    <>
      {showTree && (
        <>
          {/* Sur mobile/tablette, l'arborescence s'ouvre par-dessus la page */}
          <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setShowTree(false)} />
          <FolderTree currentId={folderId} className="fixed inset-y-0 left-0 z-50 shadow-pop lg:static lg:z-auto lg:shadow-none" />
        </>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-canvas px-4">
          <button onClick={() => setShowTree((s) => !s)} className="rounded-md p-1 text-ink-muted hover:bg-surface-2 hover:text-ink" aria-label="Afficher/masquer l'arborescence">
            <PanelLeft className="h-[18px] w-[18px]" />
          </button>
          <nav className="flex min-w-0 items-center gap-1.5 text-[13.5px]">
            <Link href="/workspaces" className={cn("hover:underline", path.length ? "text-ink-muted" : "font-extrabold text-ink")}>Workspaces</Link>
            {path.map((f, i) => (
              <span key={f.id} className="flex items-center gap-1.5">
                <span className="text-ink-faint">›</span>
                <Link href={`/workspaces?f=${encodeURIComponent(f.id)}`} className={cn("truncate hover:underline", i === path.length - 1 ? "font-extrabold text-ink" : "text-ink-muted")}>
                  {f.name}
                </Link>
              </span>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <input type="range" min={0} max={3} step={1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="range hidden w-[72px] sm:block" aria-label="Taille des vignettes" disabled={view === "list"} />
            <ViewToggle view={view} onChange={setView} className="!h-8" />
          </div>
        </div>

        <div className="flex min-h-[54px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-canvas px-4 py-2">
          {selected.size > 0 ? (
            <>
              <span className="text-[13px] font-bold text-ink">{selected.size} sélectionnée{selected.size > 1 ? "s" : ""}</span>
              <Dropdown
                trigger={(_, t) => (
                  <button onClick={t} className="flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-bold text-black">
                    Changer le statut <ChevronDown className="h-4 w-4" />
                  </button>
                )}
              >
                {(close) =>
                  STATUS_ORDER.map((s) => (
                    <MenuItem
                      key={s}
                      icon={<span className="h-2 w-2 rounded-full" style={{ background: STATUS_META[s].dot }} />}
                      onClick={() => { setStatus([...selected], s); toast(`${selected.size} vidéo(s) → ${STATUS_META[s].label}`); setSelected(new Set()); close(); }}
                    >
                      {STATUS_META[s].label}
                    </MenuItem>
                  ))
                }
              </Dropdown>
              {can("organize") && moveTargets.length > 0 && (
                <Dropdown
                  trigger={(_, t) => (
                    <button onClick={t} className="flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-bold text-ink hover:bg-surface-2">
                      <FolderInput className="h-4 w-4" /> Ranger dans <ChevronDown className="h-4 w-4" />
                    </button>
                  )}
                  panelClassName="max-h-[320px] overflow-y-auto thin-scroll"
                >
                  {(close) =>
                    moveTargets.map((f) => (
                      <MenuItem
                        key={f.id}
                        icon={<FolderInput className="h-3.5 w-3.5" />}
                        onClick={async () => { close(); await moveVideos([...selected], f.campaign); setSelected(new Set()); }}
                      >
                        {f.campaign ? f.name : `${f.name} (hors dossier)`}
                      </MenuItem>
                    ))
                  }
                </Dropdown>
              )}
              {can("organize") && canArchive && (
                <button
                  onClick={async () => { await archiveVideos(selAssets.filter((a) => !a.archivedAt).map((a) => a.id), true); setSelected(new Set()); }}
                  title="Pour les vidéos en attente de retours du client : elles ne comptent plus dans votre offre, restent commentables, mais ne peuvent plus être régénérées."
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-bold text-ink hover:bg-surface-2"
                >
                  <Archive className="h-4 w-4" /> Archiver
                </button>
              )}
              {can("organize") && canUnarchive && (
                <button
                  onClick={async () => { await archiveVideos(selAssets.filter((a) => a.archivedAt).map((a) => a.id), false); setSelected(new Set()); }}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-bold text-ink hover:bg-surface-2"
                >
                  <ArchiveRestore className="h-4 w-4" /> Remettre dans le workspace
                </button>
              )}
              <button onClick={() => setSelected(new Set())} className="flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-ink-soft hover:bg-surface-2">
                <X className="h-4 w-4" /> Annuler
              </button>
            </>
          ) : (
            <>
              <div className="relative w-full sm:w-auto">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={folderId === ROOT_ID ? "Rechercher partout" : "Rechercher dans le dossier"}
                  className="h-8 w-full rounded-md sm:w-[230px] border border-line-strong bg-surface pl-8 pr-7 text-[13px] text-ink outline-none placeholder:text-ink-faint focus:border-white"
                />
                {query && (
                  <button onClick={() => setQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink" aria-label="Effacer">
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <Dropdown
                trigger={(_, t) => (
                  <button onClick={t} className="flex h-8 items-center gap-1 rounded-md px-2 text-[13px] font-bold text-ink hover:bg-surface-2">
                    <ArrowDownAZ className="h-4 w-4 text-ink-muted" /> {SORT_LABEL[sort]} <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                )}
              >
                {(close) => (Object.keys(SORT_LABEL) as Sort[]).map((k) => <MenuItem key={k} active={k === sort} onClick={() => { setSort(k); close(); }}>{SORT_LABEL[k]}</MenuItem>)}
              </Dropdown>
              <Dropdown
                trigger={(_, t) => (
                  <button onClick={t} className={cn("flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold hover:bg-surface-2", status !== "all" ? "text-white ring-1 ring-white" : "text-ink-soft")}>
                    <SlidersHorizontal className="h-4 w-4" /> {status === "all" ? "Statut" : STATUS_META[status].label} <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                )}
              >
                {(close) => (
                  <>
                    <MenuItem active={status === "all"} onClick={() => { setStatusFilter("all"); close(); }}>Tous les statuts</MenuItem>
                    {STATUS_ORDER.map((s) => (
                      <MenuItem key={s} active={status === s} icon={<span className="h-2 w-2 rounded-full" style={{ background: STATUS_META[s].dot }} />} onClick={() => { setStatusFilter(s); close(); }}>
                        {STATUS_META[s].label}
                      </MenuItem>
                    ))}
                  </>
                )}
              </Dropdown>
              {canSelect && items.length > 0 && (
                <button onClick={() => setSelected(allSelected ? new Set() : new Set(items.map((a) => a.id)))} className="flex items-center gap-2 text-[13px] text-ink-soft hover:text-ink">
                  <span className={cn("flex h-4 w-4 items-center justify-center rounded-[4px] border", allSelected ? "border-white bg-white text-black" : "border-line-strong")}>
                    {allSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                  Tout sélectionner
                </button>
              )}
            </>
          )}

          <div className="ml-auto flex items-center gap-2">
            {atBrand && (role === "founder" || role === "oncue") && (
              <button onClick={() => setDeleteOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink-muted hover:border-red-500/60 hover:text-red-400">
                <Trash2 className="h-4 w-4" /> <span className="hidden sm:inline">Supprimer le client</span>
              </button>
            )}
            {current?.campaign && can("organize") && (
              <button onClick={() => setProjectModal("rename")} className="flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">
                <Pencil className="h-4 w-4" /> <span className="hidden sm:inline">Renommer le dossier</span>
              </button>
            )}
            {can("editStyle") && (
              <button onClick={() => setStylesOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">
                <Palette className="h-4 w-4" /> <span className="hidden sm:inline">{current ? "Style" : "Styles"}</span>
              </button>
            )}
            {atBrand && can("editStyle") && (
              <Link href={`/agents?brand=${current.brandId}`} className="flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">
                <BookA className="h-4 w-4" /> <span className="hidden sm:inline">Glossaire et mémoire</span>
              </Link>
            )}
            {atBrand && can("organize") && (
              <button onClick={() => setProjectModal("create")} className="flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">
                <FolderPlus className="h-4 w-4" /> <span className="hidden sm:inline">Nouveau projet</span>
              </button>
            )}
            {!current && can("createWorkspace") && (
              <button onClick={() => setBrandOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">
                <FolderPlus className="h-4 w-4" /> <span className="hidden sm:inline">Nouveau workspace client</span>
              </button>
            )}
            {can("upload") && !current?.archive && (
              <button onClick={openUpload} className="flex h-9 items-center gap-2 rounded-lg bg-white px-3.5 text-[13px] font-bold text-black hover:bg-accent-hover">
                <Upload className="h-4 w-4" /> Importer<span className="hidden sm:inline">&nbsp;une vidéo</span>
              </button>
            )}
          </div>
        </div>

        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {subFolders.length === 0 && items.length === 0 ? (
            q || status !== "all" ? (
              <EmptyState title="Aucun résultat" text="Modifiez la recherche ou le filtre de statut." onReset={() => { setQuery(""); setStatusFilter("all"); }} />
            ) : (
              current?.archive ? (
                <EmptyState title="Aucune vidéo archivée" text="Les vidéos remises dans le workspace quittent les archives." />
              ) : <EmptyState title="Ce dossier est vide" text={current ? `Importez une première vidéo pour ${current.name}.` : "Créez un workspace client puis importez une vidéo."} onUpload={can("upload") ? openUpload : undefined} />
            )
          ) : view === "grid" ? (
            <div className={cn("grid gap-4", COLS[zoom])}>
              {subFolders.map((f) => <FolderCard key={f.id} folder={f} />)}
              {items.map((a) => <AssetCard key={a.id} asset={a} selected={selected.has(a.id)} onSelect={canSelect ? toggle : undefined} showClient={!!q} />)}
            </div>
          ) : (
            <div className="space-y-4">
              {subFolders.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{subFolders.map((f) => <FolderCard key={f.id} folder={f} compact />)}</div>}
              {items.length > 0 && <AssetTable assets={items} selected={selected} onSelect={canSelect ? toggle : undefined} />}
            </div>
          )}
        </div>
      </main>

      <NewBrandModal open={brandOpen} onClose={() => setBrandOpen(false)} />
      {projectModal && current && (
        <ProjectModal
          mode={projectModal}
          brandId={current.brandId}
          brandName={folders.find((f) => f.id === brandFolderId(current.brandId))?.name ?? ""}
          oldName={current.campaign}
          onClose={() => setProjectModal(null)}
          onDone={(name) => {
            setProjectModal(null);
            router.push(`/workspaces?f=${encodeURIComponent(campaignFolderId(current.brandId, name))}`);
          }}
        />
      )}
      <StylesManager open={stylesOpen} onClose={() => setStylesOpen(false)} brandId={current?.brandId ?? null} />
      <DeleteClientModal key={deleteOpen ? current?.brandId : "ferme"} brandId={deleteOpen ? current?.brandId ?? null : null} onClose={() => setDeleteOpen(false)} />
    </>
  );
}

function NewBrandModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { createBrand } = useStore();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const b = await createBrand(name);
    setBusy(false);
    if (b) {
      setName("");
      onClose();
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Nouveau workspace client" subtitle="Il apparaîtra dans les workspaces et au moment de l'import." className="max-w-[440px]">
      <div className="p-6">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="Nom du client (ex. Mazars)"
          className="h-11 w-full rounded-lg border border-line-strong bg-surface-2 px-3 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:border-white"
        />
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
        <button onClick={onClose} className="h-10 rounded-lg px-4 text-[13px] font-semibold text-ink-soft hover:bg-surface-2">Annuler</button>
        <button onClick={submit} disabled={!name.trim() || busy} className="h-10 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30">
          Créer le workspace
        </button>
      </div>
    </Modal>
  );
}

/** Suppression d'un client (founder) : vidéos, commentaires, style et accès sont supprimés avec lui. */
function DeleteClientModal({ brandId, onClose }: { brandId: string | null; onClose: () => void }) {
  const { allBrands, assets, comments, deleteClient } = useStore();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const brand = allBrands.find((b) => b.id === brandId);
  const videos = assets.filter((a) => a.brandId === brandId);
  const nComments = comments.filter((c) => videos.some((v) => v.id === c.assetId)).length;
  const ok = !!brand && typed.trim().toLowerCase() === brand.name.toLowerCase();
  return (
    <Modal open={!!brand} onClose={onClose} title={`Supprimer « ${brand?.name ?? ""} »`} subtitle="Cette action est définitive." className="max-w-[460px]">
      <div className="space-y-4 p-5">
        <ul className="space-y-1 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-[13px] text-ink-soft">
          <li>• {videos.length} vidéo{videos.length > 1 ? "s" : ""} et toutes leurs versions</li>
          <li>• {nComments} commentaire{nComments > 1 ? "s" : ""} et les validations</li>
          <li>• le style de sous-titres du client et son historique</li>
          <li>• les accès des monteurs et des invités à ce client</li>
        </ul>
        <p className="text-[12px] text-ink-muted">Le client reste chez le robot de sous-titrage : seuls ses éléments sur Oncue sont supprimés.</p>
        <label className="block text-[12.5px] font-semibold text-ink-soft">
          Tapez <span className="font-extrabold text-ink">{brand?.name}</span> pour confirmer
          <input value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line-strong bg-surface-2 px-3 text-[14px] text-ink outline-none focus:border-white" aria-label="Nom du client à supprimer" />
        </label>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="h-10 rounded-lg px-4 text-[13px] font-semibold text-ink-soft hover:text-ink">Annuler</button>
          <button
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true);
              const done = await deleteClient(brandId!);
              setBusy(false);
              if (done) { onClose(); router.push("/workspaces"); }
            }}
            className="h-10 rounded-lg bg-red-600 px-4 text-[13px] font-bold text-white hover:bg-red-500 disabled:opacity-30"
          >
            Supprimer définitivement
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Dossier projet d'un workspace : création ou renommage (les vidéos du dossier suivent le nouveau nom). */
function ProjectModal({ mode, brandId, brandName, oldName, onClose, onDone }: {
  mode: "create" | "rename";
  brandId: string;
  brandName: string;
  oldName: string | null;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const { createProject, renameProject } = useStore();
  const [name, setName] = useState(mode === "rename" ? oldName ?? "" : "");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    const ok = mode === "create" ? await createProject(brandId, clean) : await renameProject(brandId, oldName ?? "", clean);
    setBusy(false);
    if (ok) onDone(clean);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={mode === "create" ? "Nouveau projet" : "Renommer le dossier"}
      subtitle={mode === "create" ? `Un dossier dans ${brandName} pour ranger les vidéos d'un même projet ou d'une campagne.` : "Les vidéos du dossier suivent le nouveau nom."}
      className="max-w-[440px]"
    >
      <div className="p-6">
        <input
          autoFocus
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="Nom du dossier (ex. Campagne printemps)"
          className="h-11 w-full rounded-lg border border-line-strong bg-surface-2 px-3 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:border-white"
        />
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
        <button onClick={onClose} className="h-10 rounded-lg px-4 text-[13px] font-semibold text-ink-soft hover:bg-surface-2">Annuler</button>
        <button onClick={submit} disabled={!name.trim() || busy} className="h-10 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30">
          {mode === "create" ? "Créer le dossier" : "Renommer"}
        </button>
      </div>
    </Modal>
  );
}
