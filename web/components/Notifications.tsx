"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bell, RotateCcw } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/store";
import { timeAgo } from "@/lib/utils";
import { Dropdown } from "./Dropdown";

/** Alerte d'échec créée par la base (table notifications, migration 0007) */
export type Alert = {
  id: string;
  video_id: string;
  brand_id: string;
  kind: "echec_sous_titres" | "echec_version";
  title: string;
  reason: string;
  fix: string;
  details: string | null;
  created_at: string;
};

const WATCHERS = ["oncue", "founder", "monteur"];

/** Alertes visibles par la personne connectée (Oncue, founders, monteurs du workspace), en temps réel */
function useAlerts() {
  const { role, me, allBrands, toast } = useStore();
  const active = !!role && WATCHERS.includes(role);
  const [items, setItems] = useState<Alert[]>([]);
  const [read, setRead] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!active) return;
    const [n, r] = await Promise.all([
      supabase.from("notifications").select("id,video_id,brand_id,kind,title,reason,fix,details,created_at")
        .order("created_at", { ascending: false }).limit(40),
      supabase.from("notification_reads").select("notification_id"),
    ]);
    if (n.data) setItems(n.data as Alert[]);
    if (r.data) setRead(new Set(r.data.map((x) => x.notification_id as string)));
  }, [active]);

  useEffect(() => {
    if (!active) return;
    load();
    const channel = supabase.channel("oncue-alertes")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => load())
      .subscribe();
    const poll = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => { clearInterval(poll); supabase.removeChannel(channel); };
  }, [active, load, me?.id]);

  // Oncue : seulement l'agence affichée ; les autres rôles ne voient déjà que leurs workspaces
  const brandIds = useMemo(() => new Set(allBrands.map((b) => b.id)), [allBrands]);
  const visible = useMemo(() => items.filter((a) => brandIds.has(a.brand_id)), [items, brandIds]);
  const unread = visible.filter((a) => !read.has(a.id)).length;

  const markAllRead = useCallback(async () => {
    const ids = visible.filter((a) => !read.has(a.id)).map((a) => a.id);
    if (!ids.length) return;
    setRead((s) => new Set([...s, ...ids]));
    await supabase.from("notification_reads").upsert(ids.map((id) => ({ notification_id: id })), { ignoreDuplicates: true });
  }, [visible, read]);

  const retry = useCallback(async (videoId: string) => {
    const { data, error } = await supabase.rpc("retry_video", { v: videoId });
    if (error) { toast(`Relance impossible : ${error.message}`, true); return false; }
    toast(data === "sous_titres" ? "Sous-titrage relancé : la vidéo repasse en traitement."
      : "Nouvelle version relancée : elle arrive dans quelques minutes.");
    return true;
  }, [toast]);

  return { active, alerts: visible, unread, markAllRead, retry };
}

function AlertActions({ a, onRetry }: { a: Alert; onRetry: (id: string) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <button
        disabled={busy}
        onClick={async () => { setBusy(true); await onRetry(a.video_id); setBusy(false); }}
        className="flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12.5px] font-bold text-canvas hover:opacity-90 disabled:opacity-50"
      >
        <RotateCcw className="h-3.5 w-3.5" /> {busy ? "Relance…" : "Relancer"}
      </button>
      <Link href={`/review/${a.video_id}`} className="flex h-8 items-center rounded-lg border border-line-strong px-3 text-[12.5px] font-semibold text-ink hover:bg-surface-3">
        Voir la vidéo
      </Link>
    </div>
  );
}

/** Cloche de l'en-tête : alertes d'échec du sous-titrage et des nouvelles versions */
export function NotificationBell() {
  const { active, alerts, unread, markAllRead, retry } = useAlerts();
  const { assets } = useStore();
  if (!active) return null;
  const titleOf = (a: Alert) => assets.find((x) => x.id === a.video_id)?.title ?? a.title.replace(/^[^:]*:\s*/, "");
  return (
    <Dropdown
      align="right"
      panelClassName="w-[360px] max-w-[calc(100vw-16px)]"
      trigger={(open, toggle) => (
        <button
          onClick={() => { toggle(); if (!open) markAllRead(); }}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white"
          aria-label={unread ? `Notifications : ${unread} nouvelle${unread > 1 ? "s" : ""}` : "Notifications"}
        >
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#e5484d] px-1 text-[10.5px] font-bold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      )}
    >
      <div className="px-2.5 pb-1.5 pt-2">
        <p className="text-[13px] font-bold text-ink">Notifications</p>
      </div>
      <div className="thin-scroll max-h-[420px] overflow-y-auto">
        {alerts.length === 0 && <p className="px-2.5 py-6 text-center text-[12.5px] text-ink-muted">Aucune notification.</p>}
        {alerts.map((a) => (
          <div key={a.id} className="border-t border-line px-2.5 py-3">
            <div className="mb-1.5 flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5484d]" />
              <div className="min-w-0">
                <p className="text-[13px] font-bold leading-snug text-ink">Échec : {titleOf(a)}</p>
                <p className="text-[11.5px] text-ink-muted">{timeAgo(a.created_at)}</p>
              </div>
            </div>
            <div className="pl-6"><AlertActions a={a} onRetry={retry} /></div>
          </div>
        ))}
      </div>
    </Dropdown>
  );
}
