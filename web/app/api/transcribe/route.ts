import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabaseConfig";

/**
 * Transcription d'un commentaire dicté (repli quand le navigateur n'a pas la reconnaissance vocale).
 * Reçoit un enregistrement audio (champ « audio »), renvoie { text }.
 * Utilise Groq Whisper avec GROQ_API_KEY, variable PRIVÉE lue uniquement ici, côté serveur.
 * Réservé aux personnes connectées (pas de session anonyme).
 */
const MAX_BYTES = 10 * 1024 * 1024; // ~10 Mo, largement assez pour un commentaire
const MODEL = "whisper-large-v3-turbo";

export async function POST(request: NextRequest) {
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} },
  });
  const { data } = await supabase.auth.getUser();
  if (!data.user || data.user.is_anonymous) {
    return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  }

  const key = process.env.GROQ_API_KEY;
  if (!key) return NextResponse.json({ error: "Transcription non configurée." }, { status: 503 });

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json({ error: "Aucun son reçu." }, { status: 400 });
  }
  if (audio.size > MAX_BYTES) return NextResponse.json({ error: "Enregistrement trop long." }, { status: 413 });

  const body = new FormData();
  const ext = audio.type.includes("mp4") ? "mp4" : audio.type.includes("ogg") ? "ogg" : "webm";
  body.append("file", audio, `commentaire.${ext}`);
  body.append("model", MODEL);
  body.append("language", "fr");
  body.append("response_format", "json");

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body,
  }).catch(() => null);
  if (!res?.ok) return NextResponse.json({ error: "Transcription impossible." }, { status: 502 });

  const json = (await res.json().catch(() => ({}))) as { text?: string };
  return NextResponse.json({ text: (json.text ?? "").trim() });
}
