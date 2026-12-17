"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Dictée d'un commentaire.
 * 1. Reconnaissance vocale du navigateur (Web Speech, fr-FR) : le texte s'affiche en direct.
 * 2. Sinon (Firefox, certains Safari) : enregistrement audio puis transcription par /api/transcribe.
 * onText(base, live) : base = texte déjà validé, live = texte en cours de reconnaissance.
 */

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function getRecognition(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const join = (a: string, b: string) => (a && b ? `${a.replace(/\s+$/, "")} ${b.replace(/^\s+/, "")}` : a + b);

export function DictationButton({
  text,
  onChange,
  onError,
  onListeningChange,
}: {
  text: string;
  onChange: (t: string) => void;
  onError: (msg: string) => void;
  onListeningChange?: (listening: boolean) => void;
}) {
  const [state, setState] = useState<"idle" | "listening" | "recording" | "transcribing">("idle");
  const [supported, setSupported] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const media = useRef<MediaRecorder | null>(null);
  const base = useRef("");

  useEffect(() => {
    setSupported(!!getRecognition() || (typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia));
    return () => {
      rec.current?.abort();
      media.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => onListeningChange?.(state !== "idle"), [state, onListeningChange]);

  const startSpeech = (Ctor: new () => Recognition) => {
    const r = new Ctor();
    r.lang = "fr-FR";
    r.continuous = true;
    r.interimResults = true;
    base.current = text;
    let finals = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finals = join(finals, res[0].transcript.trim());
        else interim = join(interim, res[0].transcript.trim());
      }
      onChange(join(base.current, join(finals, interim)));
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") onError("Micro refusé : autorisez-le dans le navigateur.");
      else if (e.error === "network") {
        // Reconnaissance du navigateur indisponible : on passe à l'enregistrement
        rec.current = null;
        startRecording();
        return;
      } else if (e.error !== "no-speech" && e.error !== "aborted") onError("La dictée s'est interrompue.");
    };
    r.onend = () => {
      if (rec.current === r) {
        rec.current = null;
        setState("idle");
      }
    };
    rec.current = r;
    r.start();
    setState("listening");
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t));
      const m = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      base.current = text;
      m.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      m.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        media.current = null;
        if (!chunks.length) return setState("idle");
        setState("transcribing");
        const form = new FormData();
        form.append("audio", new Blob(chunks, { type: m.mimeType || "audio/webm" }));
        try {
          const res = await fetch("/api/transcribe", { method: "POST", body: form });
          const json = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
          if (!res.ok) onError(json.error ?? "Transcription impossible.");
          else if (json.text) onChange(join(base.current, json.text));
          else onError("Rien n'a été compris, réessayez.");
        } catch {
          onError("Transcription impossible.");
        }
        setState("idle");
      };
      media.current = m;
      m.start();
      setState("recording");
    } catch {
      onError("Micro refusé ou introuvable.");
      setState("idle");
    }
  };

  const toggle = () => {
    if (state === "listening") return rec.current?.stop();
    if (state === "recording") return media.current?.stop();
    if (state === "transcribing") return;
    const Ctor = getRecognition();
    if (Ctor) startSpeech(Ctor);
    else startRecording();
  };

  if (!supported) return null;
  const active = state === "listening" || state === "recording";
  const label = state === "transcribing" ? "Transcription…" : active ? "Arrêter la dictée" : "Dicter un commentaire";

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={state === "transcribing"}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "relative grid h-7 w-7 place-items-center rounded-md transition-colors",
        active ? "bg-red-500 text-white" : "bg-field text-ink-muted hover:text-ink",
      )}
    >
      {active && <span className="absolute inset-0 animate-ping rounded-md bg-red-500/40" aria-hidden />}
      {state === "transcribing" ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : active ? (
        <Square className="relative h-3 w-3 fill-current" />
      ) : (
        <Mic className="h-3.5 w-3.5" />
      )}
    </button>
  );
}
