"use client";

import { useStore } from "@/lib/store";
import { PLAN_LABEL } from "@/lib/plans";
import { cn } from "@/lib/utils";

/** Offre de l'agence et utilisation (vidéos en stock, places, modifications de style). */
export function PlanUsage({ className }: { className?: string }) {
  const { usage, orgName, role } = useStore();
  if (!usage || role === "client") return null;
  const items: { label: string; used: number; max: number | null }[] = [
    { label: "Vidéos (hors archives)", used: usage.videos_used, max: usage.videos },
    { label: "Places de l'équipe", used: usage.places_used, max: usage.places },
  ];
  if (usage.style_edits !== null) items.push({ label: "Modifications du style ce mois-ci", used: usage.style_edits_used, max: usage.style_edits });
  return (
    <section className={cn("rounded-card bg-surface p-4 shadow-card", className)} aria-label="Offre et utilisation">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 className="text-[14px] font-extrabold text-ink">Offre {PLAN_LABEL[usage.plan]}</h2>
        {orgName && <span className="text-[12.5px] text-ink-muted">{orgName}</span>}
        {!usage.invites && <span className="text-[12px] text-ink-faint">· sans accès invités</span>}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {items.map((it) => {
          const full = it.max !== null && it.used >= it.max;
          const pct = it.max ? Math.min(100, Math.round((it.used / it.max) * 100)) : 0;
          return (
            <div key={it.label}>
              <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="text-ink-muted">{it.label}</span>
                <span className={cn("font-bold tabular-nums", full ? "text-red-400" : "text-ink")}>
                  {it.used}{it.max !== null ? ` / ${it.max}` : " · illimité"}
                </span>
              </div>
              {it.max !== null && (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div className={cn("h-full rounded-full", full ? "bg-red-500" : "bg-white")} style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
