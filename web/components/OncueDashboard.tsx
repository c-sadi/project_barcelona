"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Building2, Clapperboard, Scissors, UserRound } from "lucide-react";
import { Spinner } from "@/components/Common";
import { useStore } from "@/lib/store";
import { PLAN_LABEL, PLAN_VIDEOS } from "@/lib/plans";
import type { Plan } from "@/lib/types";
import { supabase } from "@/lib/supabase";

type Org = {
  id: string; name: string; plan: string; videos_used: number | null; videos_max: number | null;
  clients: number; founders: number; monteurs: number; clientUsers: number;
};

/**
 * Tableau de bord de l'équipe Oncue : les agences et un accès à leur espace.
 * Pas de liste de vidéos ni de suivi du travail des équipes.
 */
export function OncueDashboard() {
  const { me, setAgency, toast } = useStore();
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [reload, setReload] = useState(0);

  // Offre d'une agence (réservé à Oncue)
  const saveOffer = async (org: Org, plan: Plan) => {
    const { error } = await supabase.from("organizations").update({ plan }).eq("id", org.id);
    if (error) return toast(error.message, true);
    toast(`Offre de ${org.name} mise à jour`);
    setReload((n) => n + 1);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const [o, b, m] = await Promise.all([
        supabase.from("organizations").select("id,name,plan").order("name"),
        supabase.from("brands").select("id,organization_id"),
        supabase.from("memberships").select("role,organization_id,brand_id"),
      ]);
      if (!alive) return;
      const brands = (b.data ?? []) as { id: string; organization_id: string | null }[];
      const members = (m.data ?? []) as { role: string; organization_id: string | null; brand_id: string | null }[];
      const orgOf = (row: { organization_id: string | null; brand_id: string | null }) =>
        row.organization_id ?? brands.find((x) => x.id === row.brand_id)?.organization_id ?? null;
      const list = (o.data ?? []) as { id: string; name: string; plan: string }[];
      const used = await Promise.all(list.map((org) => supabase.rpc("org_usage", { o: org.id })));
      if (!alive) return;
      setOrgs(
        list.map((org, i) => {
          const mine = members.filter((x) => orgOf(x) === org.id);
          const u = ((used[i].data as { videos_used: number; videos: number | null }[] | null) ?? [])[0];
          return {
            ...org,
            videos_used: u ? u.videos_used : null,
            videos_max: u ? u.videos : null,
            clients: brands.filter((x) => x.organization_id === org.id).length,
            founders: mine.filter((x) => x.role === "founder").length,
            monteurs: mine.filter((x) => x.role === "monteur").length,
            clientUsers: mine.filter((x) => x.role === "client").length,
          };
        }),
      );
    })();
    return () => {
      alive = false;
    };
  }, [reload]);

  return (
    <main className="thin-scroll min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6 lg:py-10">
        <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-muted">Espace Oncue</p>
        <h1 className="mt-1 text-[26px] font-extrabold tracking-tight text-ink sm:text-[32px]">Bonjour {me?.name.split(" ")[0]}</h1>
        <p className="mt-1 text-[14px] text-ink-soft">Les agences qui utilisent Oncue. Ouvrez l&apos;espace d&apos;une agence pour y travailler avec ses équipes.</p>

        {!orgs ? (
          <div className="grid h-48 place-items-center"><Spinner className="h-6 w-6" /></div>
        ) : orgs.length === 0 ? (
          <p className="mt-8 text-ink-muted">Aucune agence pour le moment.</p>
        ) : (
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {orgs.map((org) => (
              <section key={org.id} className="flex flex-col rounded-card bg-surface p-5 shadow-card">
                <div className="flex items-center gap-3">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-[17px] font-extrabold text-black">{org.name.charAt(0)}</span>
                  <div className="min-w-0">
                    <h2 className="truncate text-[18px] font-bold text-ink">{org.name}</h2>
                    <p className="text-[12.5px] text-ink-muted">Agence · offre {PLAN_LABEL[org.plan as Plan] ?? org.plan}</p>
                  </div>
                </div>
                <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat icon={<Building2 className="h-4 w-4" />} label="Clients" value={org.clients} />
                  <Stat icon={<UserRound className="h-4 w-4" />} label="Founders" value={org.founders} />
                  <Stat icon={<Scissors className="h-4 w-4" />} label="Monteurs" value={org.monteurs} />
                  <Stat icon={<Clapperboard className="h-4 w-4" />} label="Accès client" value={org.clientUsers} />
                </dl>
                <OfferEditor org={org} onSave={saveOffer} />
                <Link
                  href="/workspaces"
                  onClick={() => setAgency(org.id)}
                  className="mt-5 flex h-10 items-center justify-center gap-2 rounded-lg bg-white text-[13.5px] font-bold text-black hover:bg-accent-hover"
                >
                  Ouvrir l&apos;espace {org.name} <ArrowRight className="h-4 w-4" />
                </Link>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg bg-surface-2 px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">{icon} {label}</dt>
      <dd className="mt-1 text-[20px] font-extrabold tabular-nums text-ink">{value}</dd>
    </div>
  );
}

/** Choix de l'offre ; vidéos en stock de l'agence (hors démo et archives) */
function OfferEditor({ org, onSave }: { org: Org; onSave: (org: Org, plan: Plan) => void }) {
  const plan = (org.plan in PLAN_VIDEOS ? org.plan : "studio") as Plan;
  const max = org.videos_max ?? PLAN_VIDEOS[plan];
  const select = "h-9 min-w-0 rounded-lg border border-line-strong bg-surface-2 px-2.5 text-[13px] text-ink outline-none focus:border-white disabled:opacity-60";
  return (
    <div className="mt-4 rounded-lg bg-surface-2 px-3 py-3">
      <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
        <span className="text-ink-muted">Vidéos (hors archives)</span>
        <span className="font-bold tabular-nums text-ink">
          {org.videos_used === null ? "…" : org.videos_used} / {max ?? "selon contrat"}
        </span>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <select aria-label={`Offre de ${org.name}`} value={plan} onChange={(e) => onSave(org, e.target.value as Plan)} className={select}>
          {(Object.keys(PLAN_VIDEOS) as Plan[]).map((p) => (
            <option key={p} value={p}>{PLAN_LABEL[p]} · {PLAN_VIDEOS[p] ?? "contrat"}{PLAN_VIDEOS[p] ? " vidéos" : ""}</option>
          ))}
        </select>
      </div>
    </div>
  );
}
