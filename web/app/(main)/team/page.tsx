"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Mail, Trash2, UserPlus, X } from "lucide-react";
import { PlanUsage } from "@/components/PlanUsage";
import { ROLE_OFFER_LABEL } from "@/lib/plans";
import { Avatar } from "@/components/Avatar";
import { Spinner } from "@/components/Common";
import { useStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { ROLE_LABEL, type Role } from "@/lib/permissions";
import { cn } from "@/lib/utils";

type Member = { user_id: string; role: Role; brand_id: string | null; organization_id: string | null };
type Invitation = { id: string; email: string; role: Role; brand_ids: string[]; created_at: string };

export default function TeamPage() {
  const { me, loading, updateMyName, toast, can, userById, allBrands, orgId, orgName, usage, role, refreshUsage } = useStore();
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [assign, setAssign] = useState<Set<string>>(new Set());
  const manage = can("manageTeam");

  // Les règles de la base ne renvoient que les membres que l'on a le droit de voir
  const load = useCallback(async () => {
    if (!manage) return;
    const [m, a, i] = await Promise.all([
      supabase.from("memberships").select("user_id,role,brand_id,organization_id"),
      supabase.from("workspace_assignments").select("user_id,brand_id"),
      supabase.from("invitations").select("id,email,role,brand_ids,created_at,organization_id").is("accepted_at", null).order("created_at"),
    ]);
    // Membres de l'agence courante (Oncue : celle choisie dans l'en-tête)
    const ids = new Set(allBrands.map((b) => b.id));
    const all = (m.data ?? []) as Member[];
    setMembers(orgId ? all.filter((x) => x.organization_id === orgId || (x.brand_id && ids.has(x.brand_id)) || x.role === "oncue") : all);
    const inv = (i.data ?? []) as (Invitation & { organization_id: string })[];
    setInvites(orgId ? inv.filter((x) => x.organization_id === orgId) : inv);
    refreshUsage();
    setAssign(new Set((a.data ?? []).map((x) => `${x.user_id}:${x.brand_id}`)));
  }, [manage, orgId, allBrands, refreshUsage]);

  const removeMember = async (userId: string, label: string) => {
    if (!window.confirm(`Retirer ${label} de l'agence ? La personne n'aura plus accès à Oncue.`)) return;
    const { error } = await supabase.from("memberships").delete().eq("user_id", userId);
    if (error) return toast(error.message, true);
    toast("Membre retiré");
    load();
  };
  const cancelInvite = async (id: string) => {
    const { error } = await supabase.from("invitations").delete().eq("id", id);
    if (error) return toast(error.message, true);
    toast("Invitation annulée");
    load();
  };
  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (userId: string, brandId: string) => {
    const key = `${userId}:${brandId}`;
    const on = assign.has(key);
    const { error } = on
      ? await supabase.from("workspace_assignments").delete().match({ user_id: userId, brand_id: brandId })
      : await supabase.from("workspace_assignments").insert({ user_id: userId, brand_id: brandId });
    if (error) return toast(error.message, true);
    toast(on ? "Accès retiré" : "Accès donné");
    load();
  };

  if (loading) return <main className="flex flex-1 items-center justify-center"><Spinner className="h-6 w-6" /></main>;

  const order: Role[] = ["oncue", "founder", "monteur", "client"];
  const sorted = [...members].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));

  return (
    <main className="thin-scroll min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
        <h1 className="text-[26px] font-extrabold sm:text-[32px] tracking-tight text-ink">{manage ? "Équipe" : "Mon profil"}</h1>
        {manage && <p className="mt-0.5 text-[13px] text-ink-muted">Invitez votre équipe et choisissez les workspaces clients de chaque monteur.</p>}
        {manage && <PlanUsage className="mt-5" />}

        <section className="mt-7 rounded-card bg-surface p-5 shadow-card">
          <h2 className="text-[15px] font-extrabold">Mon prénom</h2>
          <div className="mt-4 flex items-center gap-3 sm:gap-4">
            <Avatar userId={me?.id} size={44} />
            <div className="flex min-w-0 flex-1 flex-wrap gap-2">
              <input
                aria-label="Prénom affiché"
                value={name ?? me?.name ?? ""}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                className="h-10 min-w-0 flex-1 basis-40 rounded-lg border border-line-strong bg-surface-2 px-3 text-[14px] text-ink outline-none focus:border-white"
              />
              <button
                disabled={!name?.trim() || name.trim() === me?.name}
                onClick={async () => { await updateMyName(name!); setName(null); toast("Prénom mis à jour"); }}
                className="h-10 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </section>

        {manage && orgId && (
          <InviteForm
            orgId={orgId}
            orgName={orgName}
            brands={allBrands}
            invitesAllowed={usage?.invites ?? true}
            seatsFull={!!usage && usage.places !== null && usage.places_used >= usage.places}
            onDone={load}
          />
        )}
        {manage && !orgId && role === "oncue" && (
          <p className="mt-6 rounded-card bg-surface p-4 text-[13px] text-ink-muted shadow-card">Choisissez une agence dans l&apos;en-tête pour inviter des membres.</p>
        )}

        {manage && invites.length > 0 && (
          <section className="mt-6 overflow-hidden rounded-card bg-surface shadow-card">
            <h2 className="border-b border-line px-5 py-4 text-[15px] font-extrabold">Invitations en attente ({invites.length})</h2>
            <ul>
              {invites.map((inv) => (
                <li key={inv.id} className="flex items-center gap-3 border-b border-line px-5 py-3 last:border-0">
                  <Mail className="h-4 w-4 shrink-0 text-ink-muted" />
                  <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink">{inv.email}</p>
                  <span className="rounded-md bg-surface-3 px-2 py-1 text-[12px] font-semibold text-ink-soft">
                    {ROLE_LABEL[inv.role]}
                    {inv.brand_ids.length ? ` · ${inv.brand_ids.map((id) => allBrands.find((b) => b.id === id)?.name).filter(Boolean).join(", ")}` : ""}
                  </span>
                  <button onClick={() => cancelInvite(inv.id)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-3 hover:text-ink" aria-label={`Annuler l'invitation de ${inv.email}`}>
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {manage && (
          <section className="mt-6 overflow-hidden rounded-card bg-surface shadow-card">
            <h2 className="border-b border-line px-5 py-4 text-[15px] font-extrabold">Membres ({sorted.length})</h2>
            <ul>
              {sorted.map((m) => {
                const u = userById(m.user_id);
                const clientWs = m.brand_id ? allBrands.find((b) => b.id === m.brand_id)?.name : null;
                return (
                  <li key={m.user_id} className="border-b border-line px-5 py-3.5 last:border-0">
                    <div className="flex items-center gap-3">
                      <Avatar userId={m.user_id} size={34} />
                      <p className="min-w-0 flex-1 truncate text-[14px] font-bold text-ink">
                        {u.name}
                        {m.user_id === me?.id && <span className="ml-2 text-xs font-semibold text-ink-faint">(vous)</span>}
                      </p>
                      <span className="rounded-md bg-surface-3 px-2 py-1 text-[12px] font-semibold text-ink-soft">
                        {ROLE_LABEL[m.role]}{clientWs ? ` · ${clientWs}` : ""}
                      </span>
                      {role === "founder" && m.user_id !== me?.id && m.role !== "oncue" && (
                        <button onClick={() => removeMember(m.user_id, u.name)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-3 hover:text-red-400" aria-label={`Retirer ${u.name}`}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {m.role === "monteur" && (
                      <div className="mt-3 flex flex-wrap gap-1.5 pl-[46px]">
                        {allBrands.map((b) => {
                          const on = assign.has(`${m.user_id}:${b.id}`);
                          return (
                            <button
                              key={b.id}
                              onClick={() => toggle(m.user_id, b.id)}
                              aria-pressed={on}
                              className={cn(
                                "flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold transition-colors",
                                on ? "border-white bg-white text-black" : "border-line-strong text-ink-muted hover:text-ink"
                              )}
                            >
                              {on && <Check className="h-3 w-3" strokeWidth={3} />}
                              {b.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}

/** Invitation d'un membre : il crée ensuite son compte avec cet e-mail depuis la page de connexion. */
function InviteForm({ orgId, orgName, brands, invitesAllowed, seatsFull, onDone }: {
  orgId: string;
  orgName: string | null;
  brands: { id: string; name: string }[];
  invitesAllowed: boolean;
  seatsFull: boolean;
  onDone: () => void;
}) {
  const { toast } = useStore();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"monteur" | "founder" | "client">("monteur");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const roles: { id: "monteur" | "founder" | "client"; label: string; hint: string; disabled?: string }[] = [
    { id: "monteur", label: `Monteur (${ROLE_OFFER_LABEL.monteur})`, hint: "Importe et corrige les vidéos des clients choisis.", disabled: seatsFull ? "Plus de place libre" : undefined },
    { id: "founder", label: `Founder (${ROLE_OFFER_LABEL.founder})`, hint: "Gère l'agence, l'équipe et tous les clients.", disabled: seatsFull ? "Plus de place libre" : undefined },
    { id: "client", label: `Client (${ROLE_OFFER_LABEL.client})`, hint: "Valide et commente les vidéos de son workspace.", disabled: invitesAllowed ? undefined : "Non inclus dans l'offre Créateur" },
  ];
  const needBrands = role !== "founder";
  const valid = /^\S+@\S+\.\S+$/.test(email.trim()) && (!needBrands || picked.length > 0) && !roles.find((r) => r.id === role)?.disabled;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.from("invitations").insert({
      organization_id: orgId,
      email: email.trim().toLowerCase(),
      role,
      brand_ids: role === "founder" ? [] : picked,
    });
    setBusy(false);
    if (error) return toast(error.message.includes("invitations_pending_email") ? "Une invitation est déjà en attente pour cette adresse." : error.message, true);
    toast(`Invitation enregistrée : ${email.trim()} peut créer son compte depuis la page de connexion.`);
    setEmail("");
    setPicked([]);
    onDone();
  };

  return (
    <form onSubmit={submit} className="mt-6 rounded-card bg-surface p-5 shadow-card">
      <h2 className="flex items-center gap-2 text-[15px] font-extrabold"><UserPlus className="h-4 w-4" /> Ajouter un membre{orgName ? ` à ${orgName}` : ""}</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="prenom@agence.fr"
          aria-label="E-mail du membre"
          className="h-10 rounded-lg border border-line-strong bg-surface-2 px-3 text-[14px] text-ink outline-none focus:border-white"
        />
        <button disabled={!valid || busy} className="h-10 rounded-lg bg-white px-4 text-[13px] font-bold text-black hover:bg-accent-hover disabled:opacity-30">
          Inviter
        </button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Rôle">
        {roles.map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={role === r.id}
            disabled={!!r.disabled}
            onClick={() => { setRole(r.id); setPicked([]); }}
            className={cn(
              "rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40",
              role === r.id ? "border-white bg-white/5" : "border-line-strong hover:border-white/50"
            )}
          >
            <p className="text-[13px] font-bold text-ink">{r.label}</p>
            <p className="mt-0.5 text-[11.5px] leading-snug text-ink-muted">{r.disabled ?? r.hint}</p>
          </button>
        ))}
      </div>
      {needBrands && (
        <div className="mt-3">
          <p className="text-[12px] font-semibold text-ink-muted">{role === "client" ? "Son workspace client" : "Ses workspaces clients"}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {brands.map((b) => {
              const on = picked.includes(b.id);
              return (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked((p) => (role === "client" ? [b.id] : on ? p.filter((x) => x !== b.id) : [...p, b.id]))}
                  className={cn(
                    "flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold transition-colors",
                    on ? "border-white bg-white text-black" : "border-line-strong text-ink-muted hover:text-ink"
                  )}
                >
                  {on && <Check className="h-3 w-3" strokeWidth={3} />}
                  {b.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <p className="mt-3 text-[11.5px] text-ink-faint">
        La personne crée son compte sur la page de connexion (« Vous avez reçu une invitation ? ») avec cette adresse : son rôle et ses accès sont appliqués automatiquement. Si elle a déjà un compte (écran « Accès en attente »), son accès est donné tout de suite : elle n'a qu'à recharger la page.
      </p>
    </form>
  );
}
