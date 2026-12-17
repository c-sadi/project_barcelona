"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Upload, X } from "lucide-react";
import { fontFamilyName } from "@/lib/fontName";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/store";
import type { FontKey } from "@/lib/captionStyle";
import { FAMILIES, familyOf, nbLignes, type StyleV2 } from "@/lib/styleV2";
import { cn } from "@/lib/utils";

type SetFn = <K extends keyof StyleV2>(section: K, patch: StyleV2[K] extends object ? Partial<StyleV2[K]> : StyleV2[K]) => void;

/**
 * Réglages du style de sous-titres, dans l'ordre et avec les mêmes paramètres que Submagic.
 * Tous sont rendus par le robot.
 */
export function StyleSettings({ s, set, disabled }: { s: StyleV2; set: SetFn; disabled?: boolean }) {
  const fam = familyOf(s.police.font);
  const fam2 = familyOf(s.policeSecondaire.font);
  return (
    <fieldset disabled={disabled} className="min-w-0 divide-y divide-line">
      <Section>
        <Slider label="Mots affichés" value={s.motsAffiches} min={1} max={10} onChange={(v) => set("motsAffiches", v)} />
      </Section>

      <Section title="Police">
        <Row label="Famille">
          <div className="flex gap-2">
            {s.police.importee ? (
              <div className={cn(inputCls, "flex min-w-0 flex-1 items-center gap-2 font-semibold")}>
                <span className="min-w-0 flex-1 truncate">{s.police.importee.nom}</span>
                <button type="button" onClick={() => set("police", { importee: null })} className="text-ink-faint hover:text-ink" aria-label="Retirer la police importée" title="Retirer la police importée">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <select value={fam.label} onChange={(e) => set("police", { font: FAMILIES.find((f) => f.label === e.target.value)!.weights[0].font })} className={cn(inputCls, "min-w-0 flex-1 font-semibold")} aria-label="Famille de police">
                {FAMILIES.map((f) => <option key={f.label}>{f.label}</option>)}
              </select>
            )}
            <FontImport onDone={(importee) => set("police", { importee })} />
          </div>
        </Row>
        <Row label={s.police.importee ? "Police de secours" : "Graisse"}>
          <select value={s.police.font} onChange={(e) => set("police", { font: e.target.value as FontKey })} className={inputCls} aria-label="Graisse">
            {fam.weights.map((w) => <option key={w.font} value={w.font}>{w.label}</option>)}
          </select>
        </Row>
        <Slider label="Taille" unit="px" value={s.police.taille} min={36} max={110} onChange={(v) => set("police", { taille: v })} />
        <Row label="Casse">
          <Segmented value={s.police.casse} onChange={(v) => set("police", { casse: v })} options={[["phrase", "Aa"], ["majuscules", "AA"], ["minuscules", "aa"]]} />
        </Row>
      </Section>

      <Section title="Position">
        <Slider label="Verticale" unit="%" value={s.position.verticale} min={5} max={95} onChange={(v) => set("position", { verticale: v })} />
        <Slider label="Horizontale" unit="%" value={s.position.horizontale} min={5} max={95} onChange={(v) => set("position", { horizontale: v })} />
      </Section>

      <Section title="Couleurs">
        <Color label="Texte" value={s.couleurs.texte} onChange={(v) => set("couleurs", { texte: v })} />
        <Toggle label="Mots-clés en couleur" checked={s.couleurs.motsCles} onChange={(v) => set("couleurs", { motsCles: v })} />
        {s.couleurs.motsCles && (
          <>
            <Color label="Principale" value={s.couleurs.principale} onChange={(v) => set("couleurs", { principale: v })} />
            <Color label="Deuxième" value={s.couleurs.deuxieme} onChange={(v) => set("couleurs", { deuxieme: v })} />
            <Color label="Troisième" value={s.couleurs.troisieme} onChange={(v) => set("couleurs", { troisieme: v })} />
            <Slider label="Taille des mots-clés" unit="×" step={0.05} value={s.motsCles.echelle} min={1} max={1.8} onChange={(v) => set("motsCles", { echelle: v })} />
            <Slider label="Mots-clés par bloc" value={s.motsCles.maxParBloc} min={1} max={3} onChange={(v) => set("motsCles", { maxParBloc: v })} />
          </>
        )}
        <Color label="Texte mis en valeur" value={s.miseEnValeur.couleur} onChange={(v) => set("miseEnValeur", { couleur: v })} />
        <Color label="Fond mis en valeur" value={s.miseEnValeur.fond} onChange={(v) => set("miseEnValeur", { fond: v })} />
        <Color label="Mots à venir (mot à mot)" value={s.couleurs.inactif} onChange={(v) => set("couleurs", { inactif: v })} />
      </Section>

      <Section title="Contour" toggle={{ checked: s.contour.actif, onChange: (v) => set("contour", { actif: v }) }}>
        {s.contour.actif && (
          <>
            <Row label="Épaisseur">
              <Segmented value={s.contour.epaisseur} onChange={(v) => set("contour", { epaisseur: v })} options={[["fin", "Fin"], ["moyen", "Moyen"], ["epais", "Épais"]]} />
            </Row>
            <Color label="Couleur" value={s.contour.couleur} onChange={(v) => set("contour", { couleur: v })} />
          </>
        )}
      </Section>

      <Section title="Ombre" toggle={{ checked: s.ombre.active, onChange: (v) => set("ombre", { active: v }) }}>
        {s.ombre.active && (
          <>
            <Row label="Taille">
              <Segmented value={s.ombre.taille} onChange={(v) => set("ombre", { taille: v })} options={[["petite", "Petite"], ["moyenne", "Moyenne"], ["grande", "Grande"]]} />
            </Row>
            <Color label="Couleur" value={s.ombre.couleur} onChange={(v) => set("ombre", { couleur: v })} />
          </>
        )}
      </Section>

      <Section title="Emojis" toggle={{ checked: s.emojis, onChange: (v) => set("emojis", v) }} />

      <Section title="Lignes">
        <Row label="Nombre de lignes">
          <Segmented
            value={String(nbLignes(s)) as "1" | "2" | "3"}
            onChange={(v) => set("lignes", { nombre: Number(v), retourLigne: Number(v) > 1 })}
            options={[["1", "1 ligne"], ["2", "2 lignes"], ["3", "3 lignes"]]}
          />
        </Row>
        <Toggle label="Ponctuation" checked={s.lignes.ponctuation} onChange={(v) => set("lignes", { ponctuation: v })} />
        <Toggle label="Afficher pendant les silences" checked={s.lignes.silences} onChange={(v) => set("lignes", { silences: v })} />
      </Section>

      <Section title="Police secondaire" toggle={{ checked: s.policeSecondaire.actif, onChange: (v) => set("policeSecondaire", { actif: v }) }}>
        {s.policeSecondaire.actif && (
        <>
        <p className="pb-1 text-[12px] text-ink-muted">Utilisée pour les mots-clés, en gras.</p>
        <Row label="Famille">
          <select value={fam2.label} onChange={(e) => set("policeSecondaire", { font: FAMILIES.find((f) => f.label === e.target.value)!.weights[0].font })} className={inputCls} aria-label="Famille de la police secondaire">
            {FAMILIES.map((f) => <option key={f.label}>{f.label}</option>)}
          </select>
        </Row>
        <Row label="Graisse">
          <select value={s.policeSecondaire.font} onChange={(e) => set("policeSecondaire", { font: e.target.value as FontKey })} className={inputCls} aria-label="Graisse de la police secondaire">
            {fam2.weights.map((w) => <option key={w.font} value={w.font}>{w.label}</option>)}
          </select>
        </Row>
        </>
        )}
      </Section>

      <Section title="Texte mis en valeur" toggle={{ checked: s.miseEnValeur.actif, onChange: (v) => set("miseEnValeur", { actif: v }) }}>
        {s.miseEnValeur.actif && (
          <>
            <Row label="Animation">
              <select value={s.miseEnValeur.animation} onChange={(e) => set("miseEnValeur", { animation: e.target.value as StyleV2["miseEnValeur"]["animation"] })} className={inputCls} aria-label="Animation du texte mis en valeur">
                <option value="aucune">Par défaut</option>
                <option value="pop">Pop</option>
                <option value="rebond">Rebond</option>
                <option value="zoom">Zoom</option>
              </select>
            </Row>
            <Color label="Couleur du texte" value={s.miseEnValeur.couleur} onChange={(v) => set("miseEnValeur", { couleur: v })} />
            <Color label="Couleur du fond" value={s.miseEnValeur.fond} onChange={(v) => set("miseEnValeur", { fond: v })} />
            <Toggle label="Ombre" checked={s.miseEnValeur.ombre} onChange={(v) => set("miseEnValeur", { ombre: v })} />
          </>
        )}
      </Section>

      <Section title="Animations" toggle={{ checked: s.animations.actif, onChange: (v) => set("animations", { actif: v }) }}>
        {s.animations.actif && (
          <>
            <Row label="Animation du bloc">
              <select value={s.animations.bloc} onChange={(e) => set("animations", { bloc: e.target.value as StyleV2["animations"]["bloc"] })} className={inputCls} aria-label="Animation du bloc">
                <option value="aucune">Aucune</option>
                <option value="fondu">Fondu</option>
                <option value="glissement">Glissement vers le haut</option>
                <option value="pop">Pop</option>
              </select>
            </Row>
            <Row label="Animation des mots">
              <select value={s.animations.mot} onChange={(e) => set("animations", { mot: e.target.value as StyleV2["animations"]["mot"] })} className={inputCls} aria-label="Animation des mots">
                <option value="aucune">Aucune (bloc entier)</option>
                <option value="fondu">Fondu, mot à mot</option>
                <option value="pop">Pop, mot à mot</option>
                <option value="karaoke">Karaoké (le mot prononcé s'allume)</option>
                <option value="rebond">Rebond, mot à mot</option>
              </select>
            </Row>
            <Toggle label="Variantes d'animation" checked={s.animations.variantes} onChange={(v) => set("animations", { variantes: v })} />
          </>
        )}
      </Section>
    </fieldset>
  );
}

const inputCls = "h-9 w-full rounded-lg border border-line-strong bg-surface-2 px-2.5 text-[13px] text-ink outline-none focus:border-white disabled:opacity-50";

/** Importer une police .ttf / .otf : envoyée dans le bucket « fonts », le robot la télécharge au rendu. */
function FontImport({ onDone }: { onDone: (v: { nom: string; url: string }) => void }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.toLowerCase().split(".").pop();
    if (ext !== "ttf" && ext !== "otf") return toast("Choisissez un fichier de police .ttf ou .otf.", true);
    if (file.size > 20 * 1024 * 1024) return toast("Police trop lourde (20 Mo au maximum).", true);
    setBusy(true);
    const nom = fontFamilyName(await file.arrayBuffer()) || file.name.replace(/\.[^.]+$/, "");
    const path = `${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("fonts").upload(path, file, { contentType: ext === "otf" ? "font/otf" : "font/ttf" });
    setBusy(false);
    if (error) return toast(`Import impossible : ${error.message}`, true);
    onDone({ nom, url: supabase.storage.from("fonts").getPublicUrl(path).data.publicUrl });
    toast(`Police « ${nom} » importée.`);
  };
  return (
    <label className={cn("flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong px-2.5 text-[12.5px] font-semibold text-ink hover:bg-surface-2", busy && "pointer-events-none opacity-50")}>
      <Upload className="h-3.5 w-3.5" /> {busy ? "Import…" : "Importer"}
      <input type="file" accept=".ttf,.otf" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
    </label>
  );
}

function Section({ title, toggle, children }: { title?: string; toggle?: { checked: boolean; onChange: (v: boolean) => void }; children?: ReactNode }) {
  return (
    <section className="space-y-3 py-4 first:pt-0">
      {title && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
            {title}
          </h3>
          {toggle && <Switch checked={toggle.checked} onChange={toggle.onChange} label={title} />}
        </div>
      )}
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-ink-muted">
        {label}
      </span>
      <div className="w-[58%] shrink-0">{children}</div>
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-white" : "bg-surface-3")}
    >
      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full transition-all", checked ? "left-[22px] bg-black" : "left-0.5 bg-ink-faint")} />
    </button>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5 text-[13px] text-ink-muted">
        {label}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function Slider({ label, value, onChange, min, max, step = 1, unit }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string }) {
  return (
    <Row label={label}>
      <div className="flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface-2 pl-2.5 pr-3">
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
          }}
          className="w-11 bg-transparent text-[13px] tabular-nums text-ink outline-none"
          aria-label={label}
        />
        {unit && <span className="w-4 text-[12px] text-ink-faint">{unit}</span>}
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-white" aria-label={`${label} (curseur)`} />
      </div>
    </Row>
  );
}

function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value.replace("#", ""));
  useEffect(() => setText(value.replace("#", "")), [value]);
  return (
    <Row label={label}>
      <div className="flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface-2 px-2.5 focus-within:border-white">
        <label className="relative h-5 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/30" style={{ background: value }}>
          <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label} />
        </label>
        <input
          value={text}
          maxLength={7}
          onChange={(e) => {
            const v = e.target.value.replace("#", "").toUpperCase();
            setText(v);
            if (/^[0-9A-F]{6}$/.test(v)) onChange(`#${v}`);
          }}
          className="min-w-0 flex-1 bg-transparent font-mono text-[13px] uppercase text-ink outline-none"
          aria-label={`${label} (code)`}
        />
      </div>
    </Row>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex rounded-lg bg-surface-2 p-0.5">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn("h-8 flex-1 rounded-md text-[12.5px] font-semibold transition-colors", value === v ? "bg-white text-black" : "text-ink-muted hover:text-ink")}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
