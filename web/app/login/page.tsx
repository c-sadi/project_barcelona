"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Screen } from "@/components/AuthGate";
import { Spinner } from "@/components/Common";
import { Logo } from "@/components/Logo";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Personne invitée par son agence : elle crée son compte avec l'e-mail qui a reçu l'invitation
  const [signup, setSignup] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    if (signup) {
      // Accès créé par l'équipe Oncue sans boîte mail : compte créé tout de suite, sans e-mail de confirmation
      const claim = await supabase.rpc("claim_invited_account", { p_email: email.trim().toLowerCase(), p_password: password });
      if (claim.error) {
        setBusy(false);
        return setError(claim.error.message);
      }
      if (claim.data === "cree") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        if (error) {
          setBusy(false);
          setSignup(false);
          return setInfo("Compte créé. Connectez-vous avec votre e-mail et votre mot de passe.");
        }
        return void (window.location.href = "/");
      }
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { emailRedirectTo: window.location.origin },
      });
      setBusy(false);
      if (error) return setError(error.message.includes("Password") ? "Mot de passe trop court (8 caractères minimum)." : error.message);
      if (data.session) return void (window.location.href = "/");
      return setInfo("Compte créé. Ouvrez l'e-mail de confirmation, puis connectez-vous.");
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(error.message === "Invalid login credentials" ? "E-mail ou mot de passe incorrect." : error.message);
      setBusy(false);
      return;
    }
    // Rechargement complet : le middleware et les données repartent de la nouvelle session
    window.location.href = "/";
  };

  return (
    <Screen>
      <Logo className="h-11 sm:h-12" />
      <p className="mt-4 text-[12px] font-semibold uppercase tracking-[0.3em] text-ink-muted">Relecture de sous-titres</p>

      <form onSubmit={submit} className="mt-10 w-full max-w-[380px]">
        <label htmlFor="email" className="text-[12px] font-semibold text-ink-muted">E-mail</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1.5 h-12 w-full rounded-lg border border-line-strong bg-surface px-4 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:border-white"
          placeholder="vous@agence.fr"
        />
        <label htmlFor="password" className="mt-4 block text-[12px] font-semibold text-ink-muted">Mot de passe</label>
        <input
          id="password"
          type="password"
          autoComplete={signup ? "new-password" : "current-password"}
          minLength={signup ? 8 : undefined}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1.5 h-12 w-full rounded-lg border border-line-strong bg-surface px-4 text-[14px] text-ink outline-none focus:border-white"
        />
        {error && <p className="mt-3 text-[13px] font-semibold text-[#ff8a8e]" role="alert">{error}</p>}
        {info && <p className="mt-3 text-[13px] font-semibold text-emerald-300" role="status">{info}</p>}
        <button
          disabled={busy}
          className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-white text-[14px] font-bold text-black transition-colors hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? <Spinner className="h-4 w-4 border-black/20 border-t-black" /> : <>{signup ? "Créer mon compte" : "Se connecter"} <ArrowRight className="h-4 w-4" /></>}
        </button>
        <button
          type="button"
          onClick={() => { setSignup((v) => !v); setError(null); setInfo(null); }}
          className="mt-3 w-full text-center text-[12.5px] font-semibold text-ink-muted hover:text-ink"
        >
          {signup ? "J'ai déjà un compte : me connecter" : "Vous avez reçu une invitation ? Créer mon compte"}
        </button>
      </form>

    </Screen>
  );
}
