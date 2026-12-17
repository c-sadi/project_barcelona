"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookA, Brain, Check, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import { Spinner } from "@/components/Common";
import { useStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import type { Brand } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Tables glossary_terms et agent_memories (migration 0013). brand_id null = toutes les marques de l'agence. */
type Term = { id: string; brand_id: string | null; term: string; note: string | null };
type Memory = {
  id: string; brand_id: string | null; lesson: string; source: "manuel" | "commentaire";
  video_id: string | null; active: boolean; created_at: string;
};

const TOUTES = "toutes";

export default function AgentsPage() {
  return (
    <Suspense>
      <AgentsView />
    </Suspense>
  );
}

function AgentsView() {
  const params = useSearchParams();
  const { loading, role, orgId, allBrands, toast } = useStore();
  const [filter, setFilter] = useState<string>(params.get("brand") ?? TOUTES);
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const allowed = role === "oncue" || role === "founder" || role === "monteur";

  const load = useCallback(async () => {
    if (!orgId || !allowed) return;
    const [t, m] = await Promise.all([
      supabase.from("glossary_terms").select("id,brand_id,term,note").eq("organization_id", orgId).order("term"),
      supabase.from("agent_memories").select("id,brand_id,lesson,source,video_id,active,created_at").eq("organization_id", orgId).order("created_at", { ascending: false }),
    ]);
    if (t.error || m.error) toast((t.error ?? m.error)!.message, true);
    setTerms((t.data ?? []) as Term[]);
    setMemories((m.data ?? []) as Memory[]);
  }, [orgId, allowed, toast]);

  useEffect(() => { load(); }, [load]);

  // Mise à jour en direct (l'agent ajoute des leçons pendant qu'on regarde la page)
  useEffect(() => {
    if (!orgId || !allowed) return;
    const ch = supabase
      .channel(`agents-${orgId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_memories" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "glossary_terms" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [orgId, allowed, load]);

  // Une ligne « toutes les marques » s'applique aussi quand on filtre sur une marque
  const visible = <T extends { brand_id: string | null }>(rows: T[] | null) =>
    (rows ?? []).filter((r) => filter === TOUTES || r.brand_id === null || r.brand_id === filter);

  const run = async (p: PromiseLike<{ error: { message: string; code?: string } | null }>, ok: string, doublon: string) => {
    const { error } = await p;
    if (error) {
      toast(error.code === "23505" ? doublon : error.message, true);
      return false;
    }
    toast(ok);
    await load();
    return true;
  };

  if (loading) return <main className="flex flex-1 items-center justify-center"><Spinner className="h-6 w-6" /></main>;

  return (
    <main className="thin-scroll min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
        <h1 className="text-[26px] font-extrabold tracking-tight text-ink sm:text-[32px]">Agents IA</h1>
        <p className="mt-0.5 text-[13px] text-ink-muted">
          Ce que les agents de sous-titrage et de retours doivent savoir sur vos marques. Tout est pris en compte dès la prochaine vidéo.
        </p>

        {!allowed ? (
          <p className="mt-6 rounded-card bg-surface p-4 text-[13px] text-ink-muted shadow-card">Cette page est réservée à l&apos;équipe de l&apos;agence.</p>
        ) : !orgId ? (
          <p className="mt-6 rounded-card bg-surface p-4 text-[13px] text-ink-muted shadow-card">Choisissez une agence dans l&apos;en-tête.</p>
        ) : (
          <>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-ink-muted">Marque</span>
              <ScopeSelect value={filter} onChange={setFilter} brands={allBrands} allLabel="Toutes les marques" />
            </div>

            <GlossarySection
              rows={terms === null ? null : visible(terms)}
              brands={allBrands}
              defaultScope={filter === TOUTES ? null : filter}
              onAdd={(term, note, brandId) =>
                run(supabase.from("glossary_terms").insert({ organization_id: orgId, brand_id: brandId, term, note }), "Mot ajouté au glossaire", "Ce mot est déjà dans le glossaire.")}
              onUpdate={(id, patch) => run(supabase.from("glossary_terms").update(patch).eq("id", id), "Mot modifié", "Ce mot est déjà dans le glossaire.")}
              onDelete={(id) => run(supabase.from("glossary_terms").delete().eq("id", id), "Mot retiré", "")}
            />

            <MemorySection
              rows={memories === null ? null : visible(memories)}
              brands={allBrands}
              defaultScope={filter === TOUTES ? null : filter}
              onAdd={(lesson, brandId) =>
                run(supabase.from("agent_memories").insert({ organization_id: orgId, brand_id: brandId, lesson, source: "manuel" }), "Consigne ajoutée", "Cette consigne existe déjà.")}
              onUpdate={(id, patch) => run(supabase.from("agent_memories").update(patch).eq("id", id), patch.active === undefined ? "Consigne modifiée" : patch.active ? "Consigne réactivée" : "Consigne mise en pause", "Cette consigne existe déjà.")}
              onDelete={(id) => run(supabase.from("agent_memories").delete().eq("id", id), "Consigne oubliée", "")}
            />
          </>
        )}
      </div>
    </main>
  );
}

function ScopeSelect({ value, onChange, brands, allLabel }: { value: string; onChange: (v: string) => void; brands: Brand[]; allLabel: string }) {
  return (
    <select
      aria-label="Marque"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-lg border border-line-strong bg-surface-2 px-2.5 text-[13px] text-ink outline-none focus:border-white"
    >
      <option value={TOUTES}>{allLabel}</option>
      {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
  );
}

function ScopeChip({ brandId, brands }: { brandId: string | null; brands: Brand[] }) {
  const name = brandId ? brands.find((b) => b.id === brandId)?.name ?? "Marque" : "Toutes les marques";
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", brandId ? "bg-surface-3 text-ink-soft" : "bg-white/10 text-ink")}>
      {name}
    </span>
  );
}

const input = "h-10 min-w-0 rounded-lg border border-line-strong bg-surface-2 px-3 text-[14px] text-ink outline-none placeholder:text-ink-muted focus:border-white";
const iconBtn = "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-2 hover:text-ink";

function GlossarySection({ rows, brands, defaultScope, onAdd, onUpdate, onDelete }: {
  rows: Term[] | null;
  brands: Brand[];
  defaultScope: string | null;
  onAdd: (term: string, note: string | null, brandId: string | null) => Promise<boolean>;
  onUpdate: (id: string, patch: Partial<Term>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [term, setTerm] = useState("");
  const [note, setNote] = useState("");
  const [scope, setScope] = useState<string>(defaultScope ?? TOUTES);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ term: "", note: "" });
  useEffect(() => { setScope(defaultScope ?? TOUTES); }, [defaultScope]);

  const add = async () => {
    if (!term.trim()) return;
    if (await onAdd(term.trim(), note.trim() || null, scope === TOUTES ? null : scope)) { setTerm(""); setNote(""); }
  };

  return (
    <section className="mt-6 rounded-card bg-surface p-5 shadow-card">
      <div className="flex items-center gap-2">
        <BookA className="h-[18px] w-[18px] text-ink-soft" />
        <h2 className="text-[15px] font-extrabold">Glossaire</h2>
        {rows && <span className="text-[12px] text-ink-muted">{rows.length}</span>}
      </div>
      <p className="mt-1 text-[13px] text-ink-muted">
        Les mots que les agents doivent toujours écrire exactement ainsi : noms de marque, produits, personnes, sigles.
      </p>

      <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input aria-label="Mot" placeholder="Mot, ex. : Forvis Mazars" value={term} maxLength={80} onChange={(e) => setTerm(e.target.value)} className={cn(input, "flex-1 basis-44")} />
        <input aria-label="Précision" placeholder="Précision (facultatif)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={cn(input, "flex-1 basis-44")} />
        <ScopeSelect value={scope} onChange={setScope} brands={brands} allLabel="Toutes les marques" />
        <button type="submit" disabled={!term.trim()} className="flex h-10 items-center gap-1.5 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30">
          <Plus className="h-4 w-4" /> Ajouter
        </button>
      </form>

      <div className="mt-4 divide-y divide-line">
        {rows === null ? (
          <div className="flex justify-center py-6"><Spinner className="h-5 w-5" /></div>
        ) : rows.length === 0 ? (
          <p className="py-4 text-[13px] text-ink-muted">Aucun mot pour l&apos;instant.</p>
        ) : (
          rows.map((r) =>
            editing === r.id ? (
              <form key={r.id} className="flex flex-wrap items-center gap-2 py-2.5" onSubmit={async (e) => {
                e.preventDefault();
                if (draft.term.trim() && await onUpdate(r.id, { term: draft.term.trim(), note: draft.note.trim() || null })) setEditing(null);
              }}>
                <input aria-label="Mot" value={draft.term} maxLength={80} onChange={(e) => setDraft({ ...draft, term: e.target.value })} className={cn(input, "h-9 flex-1 basis-40")} autoFocus />
                <input aria-label="Précision" value={draft.note} maxLength={200} placeholder="Précision" onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={cn(input, "h-9 flex-1 basis-40")} />
                <button type="submit" className={iconBtn} aria-label="Enregistrer"><Check className="h-4 w-4" /></button>
                <button type="button" onClick={() => setEditing(null)} className={iconBtn} aria-label="Annuler"><X className="h-4 w-4" /></button>
              </form>
            ) : (
              <div key={r.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <span className="text-[14px] font-semibold text-ink">{r.term}</span>
                  {r.note && <span className="ml-2 text-[13px] text-ink-muted">{r.note}</span>}
                </div>
                <ScopeChip brandId={r.brand_id} brands={brands} />
                <button onClick={() => { setEditing(r.id); setDraft({ term: r.term, note: r.note ?? "" }); }} className={iconBtn} aria-label={`Modifier ${r.term}`}><Pencil className="h-4 w-4" /></button>
                <button onClick={() => { if (window.confirm(`Retirer « ${r.term} » du glossaire ?`)) onDelete(r.id); }} className={cn(iconBtn, "hover:text-red-400")} aria-label={`Retirer ${r.term}`}><Trash2 className="h-4 w-4" /></button>
              </div>
            ),
          )
        )}
      </div>
    </section>
  );
}

function MemorySection({ rows, brands, defaultScope, onAdd, onUpdate, onDelete }: {
  rows: Memory[] | null;
  brands: Brand[];
  defaultScope: string | null;
  onAdd: (lesson: string, brandId: string | null) => Promise<boolean>;
  onUpdate: (id: string, patch: Partial<Memory>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [lesson, setLesson] = useState("");
  const [scope, setScope] = useState<string>(defaultScope ?? TOUTES);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  useEffect(() => { setScope(defaultScope ?? TOUTES); }, [defaultScope]);
  const actives = useMemo(() => (rows ?? []).filter((r) => r.active).length, [rows]);

  const add = async () => {
    if (lesson.trim().length < 3) return;
    if (await onAdd(lesson.trim(), scope === TOUTES ? null : scope)) setLesson("");
  };

  return (
    <section className="mt-6 rounded-card bg-surface p-5 shadow-card">
      <div className="flex items-center gap-2">
        <Brain className="h-[18px] w-[18px] text-ink-soft" />
        <h2 className="text-[15px] font-extrabold">Mémoire des agents</h2>
        {rows && <span className="text-[12px] text-ink-muted">{actives} active{actives > 1 ? "s" : ""}</span>}
      </div>
      <p className="mt-1 text-[13px] text-ink-muted">
        Quand un commentaire demande une amélioration valable pour toutes les vidéos, l&apos;agent la retient ici.
        Vous pouvez aussi écrire vos propres consignes, les modifier, les mettre en pause ou les oublier.
      </p>

      <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input aria-label="Nouvelle consigne" placeholder="Ex. : ne jamais couper un nom propre sur deux lignes" value={lesson} maxLength={300} onChange={(e) => setLesson(e.target.value)} className={cn(input, "flex-1 basis-72")} />
        <ScopeSelect value={scope} onChange={setScope} brands={brands} allLabel="Toutes les marques" />
        <button type="submit" disabled={lesson.trim().length < 3} className="flex h-10 items-center gap-1.5 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30">
          <Plus className="h-4 w-4" /> Ajouter
        </button>
      </form>

      <div className="mt-4 divide-y divide-line">
        {rows === null ? (
          <div className="flex justify-center py-6"><Spinner className="h-5 w-5" /></div>
        ) : rows.length === 0 ? (
          <p className="py-4 text-[13px] text-ink-muted">
            Rien en mémoire pour l&apos;instant. Les agents apprendront de vos prochains commentaires.
          </p>
        ) : (
          rows.map((r) => (
            <div key={r.id} className={cn("flex items-start gap-3 py-3", !r.active && "opacity-50")}>
              <button
                onClick={() => onUpdate(r.id, { active: !r.active })}
                role="switch"
                aria-checked={r.active}
                aria-label={r.active ? "Mettre en pause" : "Réactiver"}
                title={r.active ? "Active : cliquer pour mettre en pause" : "En pause : cliquer pour réactiver"}
                className={cn("mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors", r.active ? "bg-white" : "bg-surface-3")}
              >
                <span className={cn("h-4 w-4 rounded-full transition-transform", r.active ? "translate-x-4 bg-black" : "bg-ink-muted")} />
              </button>
              <div className="min-w-0 flex-1">
                {editing === r.id ? (
                  <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
                    e.preventDefault();
                    if (draft.trim().length >= 3 && await onUpdate(r.id, { lesson: draft.trim() })) setEditing(null);
                  }}>
                    <input aria-label="Consigne" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} className={cn(input, "h-9 flex-1 basis-60")} autoFocus />
                    <button type="submit" className={iconBtn} aria-label="Enregistrer"><Check className="h-4 w-4" /></button>
                    <button type="button" onClick={() => setEditing(null)} className={iconBtn} aria-label="Annuler"><X className="h-4 w-4" /></button>
                  </form>
                ) : (
                  <p className="text-[14px] leading-snug text-ink">{r.lesson}</p>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-muted">
                  <ScopeChip brandId={r.brand_id} brands={brands} />
                  {r.source === "commentaire" ? (
                    <span className="flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5" /> Appris d&apos;un commentaire
                      {r.video_id && <> · <Link href={`/review/${r.video_id}`} className="underline underline-offset-2 hover:text-ink">voir la vidéo</Link></>}
                    </span>
                  ) : (
                    <span>Ajoutée à la main</span>
                  )}
                  <span>· {new Date(r.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>
                </div>
              </div>
              {editing !== r.id && (
                <>
                  <button onClick={() => { setEditing(r.id); setDraft(r.lesson); }} className={iconBtn} aria-label="Modifier la consigne"><Pencil className="h-4 w-4" /></button>
                  <button onClick={() => { if (window.confirm("Oublier cette consigne ? Les agents ne l'appliqueront plus.")) onDelete(r.id); }} className={cn(iconBtn, "hover:text-red-400")} aria-label="Oublier la consigne"><Trash2 className="h-4 w-4" /></button>
                </>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
