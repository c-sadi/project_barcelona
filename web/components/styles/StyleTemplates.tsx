"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { StylePreview } from "@/components/styles/StylePreview";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/store";
import { PRESETS, StyleV2 } from "@/lib/styleV2";
import { cn } from "@/lib/utils";

/** Modèle de style (table style_templates, migration 0012). organization_id null = modèle commun d'Oncue. */
export type Template = { id: string; organization_id: string | null; name: string; position: number; style: StyleV2 };

const same = (a: StyleV2, b: StyleV2) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Tuiles « Modèles » de l'éditeur : appliquer, créer à partir des réglages en cours, mettre à jour, renommer, supprimer.
 * Oncue modifie les modèles communs ; une agence modifie ses propres modèles. Modifier un modèle commun depuis une
 * agence crée sa version de l'agence (même nom), qui remplace le modèle commun pour elle.
 */
/** Modèles visibles par la personne et actions communes (éditeur et page Styles). */
export function useStyleTemplates() {
  const { role, orgId, toast } = useStore();
  const [rows, setRows] = useState<Template[] | null>(null);
  const mine = role === "oncue" ? null : orgId;       // où sont enregistrés les modèles de la personne

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("style_templates").select("id,organization_id,name,position,data").order("position").order("created_at");
    if (error) {
      // Table absente ou erreur : on garde les modèles d'origine, sans modification possible
      setRows(PRESETS.map((p, i) => ({ id: p.id, organization_id: null, name: p.label, position: i, style: p.style })));
      return;
    }
    setRows(
      (data ?? []).flatMap((r) => {
        const parsed = StyleV2.safeParse(r.data);
        return parsed.success ? [{ id: r.id, organization_id: r.organization_id, name: r.name, position: r.position, style: parsed.data }] : [];
      }),
    );
  }, []);
  useEffect(() => { load(); }, [load]);

  // Un modèle de l'agence remplace le modèle commun de même nom
  const list = useMemo(() => {
    if (!rows) return [];
    const own = new Set(rows.filter((r) => r.organization_id).map((r) => r.name.toLowerCase()));
    return rows.filter((r) => r.organization_id || !own.has(r.name.toLowerCase()));
  }, [rows]);
  const canEdit = role === "oncue" || ((role === "founder" || role === "monteur") && !!orgId);
  const isMine = (t: Template) => t.organization_id === mine;

  const run = async (p: PromiseLike<{ error: { message: string; code?: string } | null }>, ok: string) => {
    const { error } = await p;
    if (error) {
      toast(error.code === "23505" ? "Un modèle porte déjà ce nom." : error.message, true);
      return false;
    }
    toast(ok);
    await load();
    return true;
  };

  /** Crée un modèle ; renvoie false si annulé ou refusé */
  const createFrom = async (style: StyleV2, askLabel = "Nom du nouveau modèle :") => {
    const name = window.prompt(askLabel, "")?.trim();
    if (!name) return false;
    return run(supabase.from("style_templates").insert({ organization_id: mine, name: name.slice(0, 40), data: style, position: 100 + list.length }), `Modèle « ${name} » créé`);
  };

  /** Enregistre des réglages dans un modèle (un modèle commun devient celui de l'agence) */
  const saveInto = (t: Template, style: StyleV2) =>
    isMine(t)
      ? run(supabase.from("style_templates").update({ data: style }).eq("id", t.id), `Modèle « ${t.name} » mis à jour`)
      : run(supabase.from("style_templates").insert({ organization_id: mine, name: t.name, data: style, position: t.position }), `Modèle « ${t.name} » personnalisé pour votre agence`);

  const rename = async (t: Template) => {
    const name = window.prompt("Nouveau nom du modèle :", t.name)?.trim();
    if (!name || name === t.name) return;
    if (isMine(t)) await run(supabase.from("style_templates").update({ name: name.slice(0, 40) }).eq("id", t.id), "Modèle renommé");
    else await run(supabase.from("style_templates").insert({ organization_id: mine, name: name.slice(0, 40), data: t.style, position: t.position }), `Modèle « ${name} » créé pour votre agence`);
  };

  const overridesCommon = (t: Template) => !!rows?.some((r) => !r.organization_id && r.name.toLowerCase() === t.name.toLowerCase() && r.id !== t.id);

  const remove = async (t: Template) => {
    const common = overridesCommon(t);
    const msg = common ? `Revenir au modèle commun « ${t.name} » ?` : `Supprimer le modèle « ${t.name} » ?`;
    if (!window.confirm(msg)) return;
    await run(supabase.from("style_templates").delete().eq("id", t.id), common ? "Modèle commun rétabli" : "Modèle supprimé");
  };

  return { rows, list, canEdit, isMine, overridesCommon, createFrom, saveInto, rename, remove, role };
}

export function StyleTemplates({ current, onApply, background }: { current: StyleV2; onApply: (s: StyleV2) => void; background?: string | null }) {
  const { rows, list, canEdit, isMine, createFrom, saveInto, rename, remove, role } = useStyleTemplates();
  const [editing, setEditing] = useState(false);

  const create = () => createFrom(current, "Nom du nouveau modèle (réglages en cours) :");

  const update = async (t: Template) => {
    if (!window.confirm(`Remplacer les réglages du modèle « ${t.name} » par les réglages en cours ?`)) return;
    await saveInto(t, current);
  };

  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-muted">Modèles</p>
        {canEdit && rows && (
          <button type="button" onClick={() => setEditing((v) => !v)} className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold", editing ? "bg-white text-black" : "text-ink-soft hover:bg-surface-2 hover:text-ink")}>
            {editing ? <><Check className="h-3.5 w-3.5" /> Terminé</> : <><Pencil className="h-3.5 w-3.5" /> Personnaliser</>}
          </button>
        )}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {list.map((t) => (
          <div key={t.id} className="relative">
            <button
              type="button"
              onClick={() => onApply(t.style)}
              title={`Appliquer le modèle « ${t.name} »`}
              className={cn(
                "flex w-full flex-col items-center gap-1.5 rounded-xl border p-1.5 transition",
                same(t.style, current) ? "border-white bg-white/5" : "border-line-strong hover:border-white/50",
              )}
            >
              <StylePreview style={t.style} background={background} width={64} />
              <span className="w-full truncate text-center text-[12px] font-semibold">{t.name}</span>
            </button>
            {editing && (
              <div className="mt-1 flex justify-center gap-0.5">
                <IconBtn label="Enregistrer les réglages en cours dans ce modèle" onClick={() => update(t)}><Save className="h-3.5 w-3.5" /></IconBtn>
                <IconBtn label="Renommer" onClick={() => rename(t)}><Pencil className="h-3.5 w-3.5" /></IconBtn>
                {isMine(t) && <IconBtn label="Supprimer" danger onClick={() => remove(t)}><Trash2 className="h-3.5 w-3.5" /></IconBtn>}
              </div>
            )}
          </div>
        ))}
        {editing && (
          <button
            type="button"
            onClick={create}
            className="flex aspect-[9/16] max-h-[150px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong text-[11.5px] font-semibold text-ink-soft hover:border-white/50 hover:text-ink"
          >
            <Plus className="h-4 w-4" /> Nouveau modèle
          </button>
        )}
      </div>
      {editing && (
        <p className="mt-2 text-[11.5px] leading-snug text-ink-faint">
          Réglez le style ci-dessous, puis <Save className="inline h-3 w-3" /> pour l'enregistrer dans un modèle, ou « Nouveau modèle ».
          {role === "oncue" ? " Vos modèles sont communs à toutes les agences." : " Vos modèles sont propres à votre agence."}
        </p>
      )}
    </div>
  );
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className={cn("flex h-6 w-6 items-center justify-center rounded-md text-ink-soft hover:bg-surface-2", danger ? "hover:text-red-400" : "hover:text-ink")}>
      {children}
    </button>
  );
}
