"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, LayoutTemplate, Palette, Pencil, Plus, Search, Trash2, Wand2 } from "lucide-react";
import { Spinner } from "@/components/Common";
import { Modal } from "@/components/Modal";
import { StyleEditor } from "@/components/styles/StyleEditor";
import { StylePreview } from "@/components/styles/StylePreview";
import { useStyleTemplates, type Template } from "@/components/styles/StyleTemplates";
import { loadBrandStyle, saveBrandStyle, type BrandStyle } from "@/lib/brandStyle";
import { useStore } from "@/lib/store";
import { DEFAULT_STYLE, type StyleV2 } from "@/lib/styleV2";
import type { Brand } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Ce qui est ouvert dans l'éditeur : le style d'une marque, un modèle, ou un nouveau modèle */
type Open =
  | { kind: "brand"; brand: Brand; data: BrandStyle }
  | { kind: "template"; template: Template }
  | { kind: "new" };

/**
 * Gestion des styles, ouverte depuis la page Workspaces : le style de chaque marque à laquelle la personne
 * a accès, et les modèles. Dans un workspace client, la marque de ce workspace est mise en avant.
 * Founders, monteurs et Oncue ; la base vérifie les droits de chaque marque.
 */
export function StylesManager({ open: visible, onClose, brandId }: { open: boolean; onClose: () => void; brandId?: string | null }) {
  const { role, allBrands, assets, toast } = useStore();
  const tpl = useStyleTemplates();
  const [styles, setStyles] = useState<Record<string, BrandStyle | null>>({});
  const [open, setOpen] = useState<Open | null>(null);
  const [query, setQuery] = useState("");
  const [onlyCurrent, setOnlyCurrent] = useState(true);

  useEffect(() => {
    if (!visible) {
      setOpen(null);
      setQuery("");
      setOnlyCurrent(true);
    }
  }, [visible]);

  const sorted = useMemo(() => [...allBrands].sort((a, b) => a.name.localeCompare(b.name, "fr")), [allBrands]);
  const focus = brandId && onlyCurrent ? sorted.filter((b) => b.id === brandId) : null;
  const brands = focus?.length ? focus : sorted.filter((b) => b.name.toLowerCase().includes(query.trim().toLowerCase()));

  const loadOne = useCallback(async (id: string) => {
    const data = await loadBrandStyle(id);
    setStyles((cur) => ({ ...cur, [id]: data }));
  }, []);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    (async () => {
      const res = await Promise.all(allBrands.map(async (b) => [b.id, await loadBrandStyle(b.id)] as const));
      if (alive) setStyles(Object.fromEntries(res));
    })();
    return () => {
      alive = false;
    };
  }, [allBrands, visible]);

  const thumbOf = (id: string) => assets.find((a) => a.brandId === id && a.thumb)?.thumb ?? null;

  const applyToBrand = async (t: Template, id: string) => {
    const b = allBrands.find((x) => x.id === id);
    if (!b || !window.confirm(`Appliquer le modèle « ${t.name} » à ${b.name} ? Les vidéos en attente de validation passeront au nouveau style.`)) return;
    const err = await saveBrandStyle(id, t.style);
    if (err) return toast(err, true);
    toast(`Modèle « ${t.name} » appliqué à ${b.name}`);
    loadOne(id);
  };

  // Fermer depuis l'éditeur ramène à la liste (Échap compris) ; depuis la liste, ferme la fenêtre
  const close = () => {
    if (open) {
      if (!window.confirm("Fermer l'éditeur ? Les modifications non enregistrées seront perdues.")) return;
      setOpen(null);
    } else onClose();
  };

  const title = !open
    ? "Styles"
    : open.kind === "brand"
      ? `Style des sous-titres · ${open.brand.name}`
      : open.kind === "template"
        ? `Modèle · ${open.template.name}`
        : "Nouveau modèle";
  const subtitle = !open
    ? "Le style de sous-titres de chaque marque, et les modèles qui servent de point de départ."
    : open.kind === "brand"
      ? "Appliqué automatiquement à toutes les vidéos de ce client."
      : "Un modèle sert de point de départ : il ne change aucune marque tant qu'on ne l'applique pas.";

  return (
    <Modal open={visible} onClose={close} title={title} subtitle={subtitle} className="max-w-[980px]">
      {open?.kind === "brand" ? (
        <StyleEditor
          clientName={open.brand.name}
          initial={open.data.style}
          styleId={open.data.styleId}
          background={thumbOf(open.brand.id)}
          saveLabel="Enregistrer le style"
          backLabel="Retour aux styles"
          notice={
            open.data.source === "editeur"
              ? null
              : open.data.source === "ancien"
                ? "Ce style a été repris du robot : vérifiez les réglages avant d'enregistrer."
                : "Le style actuel de ce client est géré directement par le robot et n'est pas visible ici : l'éditeur part d'un style par défaut. En enregistrant, il remplacera le style du robot."
          }
          onBack={() => setOpen(null)}
          onSave={async (st) => {
            const err = await saveBrandStyle(open.brand.id, st);
            if (err) {
              toast(err, true);
              return false;
            }
            toast(`Style de ${open.brand.name} enregistré et appliqué : les prochaines vidéos et celles en attente de validation passent au nouveau style.`);
            loadOne(open.brand.id);
            setOpen(null);
            return true;
          }}
        />
      ) : open ? (
        <StyleEditor
          clientName={open.kind === "template" ? open.template.name : "Nouveau modèle"}
          initial={open.kind === "template" ? open.template.style : DEFAULT_STYLE}
          styleId={null}
          showTemplates={open.kind === "new"}
          saveLabel={open.kind === "template" ? "Enregistrer le modèle" : "Créer le modèle"}
          backLabel="Retour aux styles"
          onBack={() => setOpen(null)}
          onSave={async (st: StyleV2) => {
            const ok = open.kind === "template" ? await tpl.saveInto(open.template, st) : await tpl.createFrom(st);
            if (ok) setOpen(null);
            return ok;
          }}
        />
      ) : (
        <div className="space-y-7 p-4 sm:p-6">
          {/* ---------- Styles des marques ---------- */}
          <section>
            <div className="flex flex-wrap items-center gap-2">
              <Palette className="h-[18px] w-[18px] text-ink-soft" />
              <h3 className="text-[15px] font-extrabold">{focus?.length ? "Style de ce client" : "Styles des marques"}</h3>
              {!focus?.length && <span className="text-[12px] text-ink-muted">{allBrands.length}</span>}
              {focus?.length ? (
                <button type="button" onClick={() => setOnlyCurrent(false)} className="ml-auto text-[12.5px] font-semibold text-ink-soft underline underline-offset-2 hover:text-ink">
                  Voir toutes les marques ({allBrands.length})
                </button>
              ) : (
                allBrands.length > 6 && (
                  <label className="ml-auto flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface-2 px-2.5 text-[13px]">
                    <Search className="h-4 w-4 text-ink-muted" />
                    <input aria-label="Chercher une marque" placeholder="Chercher une marque" value={query} onChange={(e) => setQuery(e.target.value)} className="w-40 bg-transparent text-ink outline-none placeholder:text-ink-muted" />
                  </label>
                )
              )}
            </div>
            {brands.length === 0 ? (
              <p className="py-4 text-[13px] text-ink-muted">{allBrands.length ? "Aucune marque ne correspond." : "Aucune marque pour l'instant."}</p>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {brands.map((b) => {
                  const st = styles[b.id];
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={!st}
                      onClick={() => st && setOpen({ kind: "brand", brand: b, data: st })}
                      className="group flex flex-col items-center gap-2 rounded-xl border border-line-strong p-2.5 transition hover:border-white/50 disabled:cursor-wait"
                    >
                      {st === undefined ? (
                        <div className="grid aspect-[9/16] w-[110px] place-items-center rounded-lg bg-surface-2"><Spinner /></div>
                      ) : st === null ? (
                        <div className="grid aspect-[9/16] w-[110px] place-items-center rounded-lg bg-surface-2 px-2 text-center text-[11px] text-ink-faint">Style illisible</div>
                      ) : (
                        <StylePreview style={st.style} background={thumbOf(b.id)} width={110} />
                      )}
                      <span className="w-full truncate text-center text-[13px] font-semibold text-ink">{b.name}</span>
                      <BrandStatus st={st} />
                      <span className="flex items-center gap-1 text-[12px] font-semibold text-ink-muted group-hover:text-ink">
                        <Pencil className="h-3.5 w-3.5" /> Modifier
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* ---------- Modèles ---------- */}
          <section className="border-t border-line pt-6">
            <div className="flex flex-wrap items-center gap-2">
              <LayoutTemplate className="h-[18px] w-[18px] text-ink-soft" />
              <h3 className="text-[15px] font-extrabold">Modèles</h3>
              {tpl.list.length > 0 && <span className="text-[12px] text-ink-muted">{tpl.list.length}</span>}
              {tpl.canEdit && (
                <button type="button" onClick={() => setOpen({ kind: "new" })} className="ml-auto flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-bold text-black hover:bg-accent-hover">
                  <Plus className="h-4 w-4" /> Nouveau modèle
                </button>
              )}
            </div>
            <p className="mt-1 text-[13px] text-ink-muted">
              {role === "oncue"
                ? "Les modèles communs sont proposés à toutes les agences."
                : "Les modèles communs viennent d'Oncue. Si vous en modifiez un, votre version le remplace pour votre agence."}
            </p>
            {!tpl.rows ? (
              <div className="flex justify-center py-8"><Spinner className="h-5 w-5" /></div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {tpl.list.map((t) => (
                  <div key={t.id} className="flex flex-col items-center gap-2 rounded-xl border border-line-strong p-2.5">
                    <button type="button" onClick={() => tpl.canEdit && setOpen({ kind: "template", template: t })} title={`Modifier le modèle « ${t.name} »`}>
                      <StylePreview style={t.style} width={110} />
                    </button>
                    <span className="w-full truncate text-center text-[13px] font-semibold text-ink">{t.name}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", t.organization_id ? "bg-white/10 text-ink" : "bg-surface-3 text-ink-soft")}>
                      {t.organization_id ? (tpl.overridesCommon(t) ? "Personnalisé" : "Votre agence") : "Commun"}
                    </span>
                    {tpl.canEdit && (
                      <div className="flex items-center gap-0.5">
                        <IconBtn label="Modifier les réglages" onClick={() => setOpen({ kind: "template", template: t })}><Wand2 className="h-3.5 w-3.5" /></IconBtn>
                        <IconBtn label="Renommer" onClick={() => tpl.rename(t)}><Pencil className="h-3.5 w-3.5" /></IconBtn>
                        <IconBtn label="Dupliquer" onClick={() => tpl.createFrom(t.style, `Nom de la copie de « ${t.name} » :`)}><Copy className="h-3.5 w-3.5" /></IconBtn>
                        {tpl.isMine(t) && (
                          <IconBtn label={tpl.overridesCommon(t) ? "Revenir au modèle commun" : "Supprimer"} danger onClick={() => tpl.remove(t)}><Trash2 className="h-3.5 w-3.5" /></IconBtn>
                        )}
                      </div>
                    )}
                    {sorted.length > 0 && (
                      <select
                        aria-label={`Appliquer le modèle ${t.name} à une marque`}
                        value=""
                        onChange={(e) => e.target.value && applyToBrand(t, e.target.value)}
                        className="h-8 w-full rounded-lg border border-line-strong bg-surface-2 px-2 text-[12px] text-ink-soft outline-none focus:border-white"
                      >
                        <option value="">Appliquer à…</option>
                        {sorted.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

function BrandStatus({ st }: { st: BrandStyle | null | undefined }) {
  if (!st) return <span className="h-[18px]" />;
  const [label, tone] =
    st.sync === "pending" || st.sync === "update_pending"
      ? ["Envoi au robot…", "bg-amber-500/15 text-amber-200"]
      : st.source === "editeur"
        ? ["À jour", "bg-white/10 text-ink"]
        : ["Style du robot", "bg-surface-3 text-ink-soft"];
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tone)}>{label}</span>;
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className={cn("flex h-7 w-7 items-center justify-center rounded-md text-ink-soft hover:bg-surface-2", danger ? "hover:text-red-400" : "hover:text-ink")}>
      {children}
    </button>
  );
}
