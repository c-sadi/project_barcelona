"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ChevronDown, LogOut, Plus, Users } from "lucide-react";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";
import { Dropdown, MenuItem } from "./Dropdown";
import { Logo } from "./Logo";
import { NotificationBell } from "./Notifications";
import { useUpload } from "./UploadModal";
import { ROLE_LABEL } from "@/lib/permissions";

const NAV = [
  { href: "/", label: "Tableau de bord" },
  { href: "/workspaces", label: "Workspaces" },
  { href: "/reviews", label: "Révisions" },
  { href: "/agents", label: "Agents IA" },
  { href: "/team", label: "Équipe" },
];

export function AppHeader() {
  const path = usePathname();
  const { me, role, orgName, can, signOut } = useStore();
  // Oncue : tableau de bord des agences et accès à leur espace, sans la vue « Révisions » du travail en cours
  const nav = NAV.filter((n) => (n.href !== "/team" || can("manageTeam")) && (n.href !== "/reviews" || role !== "oncue") && (n.href !== "/agents" || can("editStyle")));
  const upload = useUpload();
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <header className="relative z-40 shrink-0 border-b border-chrome-line bg-chrome text-white">
      <div className="relative flex h-14 items-center px-3 sm:px-5">
      <Link href="/" className="flex items-center gap-3" aria-label="Accueil">
        <Logo kind="mark" className="h-[22px] sm:hidden" />
        <Logo className="hidden h-[20px] sm:block" />
      </Link>
      <span className="mx-3 hidden h-4 w-px bg-white/25 sm:block" />
      <AgencyName className="hidden sm:block" />

      {/* Navigation centrale (grand écran) */}
      <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 rounded-full border border-chrome-line bg-chrome-deep p-1 lg:flex">
        {nav.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className={cn(
              "rounded-full px-5 py-[7px] text-[13px] font-semibold transition-colors",
              isActive(n.href) ? "bg-white text-black" : "text-white/75 hover:text-white"
            )}
          >
            {n.label}
          </Link>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <NotificationBell />
        {can("upload") && <button
          onClick={() => upload.open()}
          className="flex h-9 items-center gap-1.5 rounded-lg bg-white px-3.5 text-[13px] font-bold text-black transition-colors hover:bg-accent-hover"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} /> <span className="hidden sm:inline">Importer</span>
        </button>}
        <Dropdown
          align="right"
          trigger={(_, toggle) => (
            <button onClick={toggle} className="ml-1 rounded-full" aria-label="Profil">
              <Avatar userId={me?.id} size={32} />
            </button>
          )}
          panelClassName="w-[250px]"
        >
          {(close) => (
            <>
              <div className="flex items-center gap-2.5 px-2.5 py-2">
                <Avatar userId={me?.id} size={34} />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold text-ink">{me?.name}</p>
                  <p className="truncate text-[12px] text-ink-muted">
                    {role ? ROLE_LABEL[role] : ""}{orgName ? ` · ${orgName}` : ""}
                  </p>
                </div>
              </div>
              <div className="my-1 h-px bg-line" />
              <Link href="/team" onClick={close}>
                <MenuItem icon={<Users className="h-4 w-4" />}>{can("manageTeam") ? "Équipe et prénom" : "Changer mon prénom"}</MenuItem>
              </Link>
              <MenuItem icon={<LogOut className="h-4 w-4" />} onClick={() => { close(); signOut(); }}>Se déconnecter</MenuItem>
            </>
          )}
        </Dropdown>
      </div>
      </div>

      {/* Navigation mobile et tablette : rangée sous la barre, défilable */}
      <nav className="thin-scroll flex gap-1 overflow-x-auto px-3 pb-2.5 lg:hidden">
        <AgencyName className="shrink-0 sm:hidden" />
        {nav.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className={cn(
              "shrink-0 rounded-full px-4 py-[7px] text-[13px] font-semibold transition-colors",
              isActive(n.href) ? "bg-white text-black" : "bg-chrome-deep text-white/75 hover:text-white"
            )}
          >
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/**
 * Nom de l'agence à côté du logo (Capt Production, Peech Studio…).
 * Oncue voit toutes les agences et peut en choisir une ; les autres rôles voient seulement la leur.
 */
function AgencyName({ className }: { className?: string }) {
  const { role, orgs, orgId, orgName, setAgency } = useStore();
  const pill = "flex h-8 max-w-[220px] items-center gap-1.5 rounded-full border border-chrome-line bg-chrome-deep px-3 text-[12.5px] font-semibold text-white/85";
  if (role !== "oncue") {
    if (!orgName) return null;
    return <span className={cn(pill, "cursor-default", className)}><span className="truncate">{orgName}</span></span>;
  }
  return (
    <Dropdown
      className={className}
      trigger={(_, toggle) => (
        <button onClick={toggle} className={cn(pill, "hover:text-white")} aria-label="Changer d'agence">
          <span className="truncate">{orgName ?? "Toutes les agences"}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        </button>
      )}
      panelClassName="w-[240px] max-h-[60vh] overflow-y-auto thin-scroll"
    >
      {(close) => (
        <>
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Agences</p>
          {[{ id: null as string | null, name: "Toutes les agences" }, ...orgs].map((o) => (
            <MenuItem
              key={o.id ?? "toutes"}
              active={orgId === o.id}
              icon={orgId === o.id ? <Check className="h-3.5 w-3.5" /> : <span className="w-3.5" />}
              onClick={() => { setAgency(o.id); close(); }}
            >
              {o.name}
            </MenuItem>
          ))}
        </>
      )}
    </Dropdown>
  );
}
