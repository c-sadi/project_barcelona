"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useStore } from "@/lib/store";
import { Spinner } from "./Common";
import { Logo } from "./Logo";

/** Protège toutes les pages sauf /login : session obligatoire, puis un rôle attribué. */
export function AuthGate({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { authReady, session, loading, needsName, role, signOut } = useStore();
  const isLogin = path?.startsWith("/login");

  useEffect(() => {
    if (authReady && !session && !isLogin) window.location.replace("/login");
  }, [authReady, session, isLogin]);

  if (isLogin) return <>{children}</>;
  if (!authReady || !session || loading) {
    return (
      <Screen>
        <Spinner className="h-6 w-6" />
      </Screen>
    );
  }
  if (!role) {
    return (
      <Screen>
        <Logo className="h-10" />
        <h1 className="mt-10 text-center text-[22px] font-extrabold">Accès en attente</h1>
        <p className="mt-2 max-w-[380px] text-center text-[14px] text-ink-muted">
          Votre compte n'a pas encore de rôle. Demandez à votre agence de vous donner accès à un workspace.
        </p>
        <button onClick={signOut} className="mt-8 h-11 rounded-lg border border-line-strong px-5 text-[13px] font-bold text-ink hover:border-white">
          Se déconnecter
        </button>
      </Screen>
    );
  }
  if (needsName) return <AskName />;
  return <>{children}</>;
}

export function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-black px-6 text-white">
      {/* Arc lumineux en fond */}
      <div className="pointer-events-none absolute left-1/2 top-[18%] h-[1100px] w-[1100px] -translate-x-1/2 rounded-full border border-white/25 shadow-[0_0_120px_rgba(255,255,255,0.06)_inset]" />
      <div className="relative flex flex-col items-center">{children}</div>
    </div>
  );
}

function AskName() {
  const { updateMyName } = useStore();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    await updateMyName(name);
    setBusy(false);
  };

  return (
    <Screen>
      <Logo className="h-11 sm:h-12" />
      <p className="mt-4 text-[12px] font-semibold uppercase tracking-[0.3em] text-ink-muted">Espace révision</p>
      <h1 className="brand-gradient-text mt-10 text-center text-[34px] font-extrabold sm:text-[44px] leading-[1.05] tracking-tight">
        Validez vos vidéos,
        <br />
        image par image.
      </h1>
      <form onSubmit={submit} className="mt-10 w-full max-w-[380px]">
        <label htmlFor="name" className="text-[12px] font-semibold text-ink-muted">Votre prénom (pour signer vos commentaires)</label>
        <input
          id="name"
          autoFocus
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex. Camille"
          className="mt-1.5 h-12 w-full rounded-lg border border-line-strong bg-surface px-4 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:border-white"
        />
        <button
          disabled={busy || !name.trim()}
          className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-white text-[14px] font-bold text-black transition-colors hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? <Spinner className="h-4 w-4 border-black/20 border-t-black" /> : <>Entrer <ArrowRight className="h-4 w-4" /></>}
        </button>
      </form>
    </Screen>
  );
}
