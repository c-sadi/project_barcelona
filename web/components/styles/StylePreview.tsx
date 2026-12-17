"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { FONTS } from "@/lib/captionStyle";
import { STROKE_PX, nbLignes, type StyleV2 } from "@/lib/styleV2";

const SAMPLE = "Chez nous, chaque projet commence par une écoute attentive de vos équipes et de vos objectifs.";
const KEYWORDS = new Set(["projet", "écoute", "objectifs", "équipes"]);
const W = 1080;
const SHADOW = { petite: [2, 1], moyenne: [4, 2], grande: [8, 4] } as const;

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/**
 * Aperçu 9:16 en direct (HTML/CSS). C'est une approximation du rendu du robot :
 * positions et tailles sont à l'échelle de 1080×1920.
 */
export function StylePreview({ style: s, background, width = 270 }: { style: StyleV2; background?: string | null; width?: number }) {
  const k = width / W;
  const blocks = useMemo(() => {
    const words = SAMPLE.split(" ");
    const out: string[][] = [];
    for (let i = 0; i < words.length; i += s.motsAffiches) out.push(words.slice(i, i + s.motsAffiches));
    return out;
  }, [s.motsAffiches]);

  const anim = s.animations.actif;
  const progressive = anim && s.animations.mot !== "aucune";
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), progressive ? 320 : 1400);
    return () => clearInterval(id);
  }, [progressive]);

  // Mot à mot : on avance mot par mot, puis bloc suivant
  let block = 0;
  let shown = Infinity;
  if (progressive) {
    const lens = blocks.map((b) => b.length + 2);
    const total = lens.reduce((a, b) => a + b, 0);
    let t = tick % total;
    while (t >= lens[block]) t -= lens[block++];
    shown = t;
  } else block = tick % blocks.length;
  const words = blocks[block] ?? [];

  // Petite animation d'entrée du bloc (fondu, glissement, pop)
  const [entered, setEntered] = useState(true);
  useEffect(() => {
    if (!anim || s.animations.bloc === "aucune") return setEntered(true);
    setEntered(false);
    const id = setTimeout(() => setEntered(true), 40);
    return () => clearTimeout(id);
  }, [block, anim, s.animations.bloc]);
  useImportedFont(s.police.importee);
  const blocStyle: CSSProperties = entered
    ? { opacity: 1, transform: "none" }
    : s.animations.bloc === "glissement"
      ? { opacity: 0, transform: `translateY(${40 * k}px)` }
      : s.animations.bloc === "pop"
        ? { opacity: 0, transform: "scale(0.8)" }
        : { opacity: 0 };

  const f = FONTS[s.police.font];
  const imp = s.police.importee;
  const fontFamily = imp ? `'${imp.nom.replace(/'/g, "")}', ${f.css}` : f.css;
  const caseFn = (w: string) => (s.police.casse === "majuscules" ? w.toUpperCase() : s.police.casse === "minuscules" ? w.toLowerCase() : w);
  const clean = (w: string) => (s.lignes.ponctuation ? w : w.replace(/[.,;:!?]/g, ""));
  const [blur, off] = SHADOW[s.ombre.taille];
  const shadow = s.ombre.active ? `${off * 2 * k}px ${off * 2 * k}px ${Math.max(blur * 2 * k, 0.5)}px ${rgba(s.ombre.couleur, 0.7)}` : "none";
  const stroke = s.contour.actif ? `${Math.max(STROKE_PX[s.contour.epaisseur] * k, 0.5)}px ${s.contour.couleur}` : undefined;
  const keyColors = [s.couleurs.principale, s.couleurs.deuxieme, s.couleurs.troisieme];
  let keyUsed = 0;

  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-xl border border-line-strong bg-gradient-to-b from-[#3b4252] to-[#14171c]"
      style={{ width, height: width * (16 / 9) }}
    >
      {background && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={background} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />
      )}
      <div
        className="absolute -translate-x-1/2 -translate-y-1/2"
        style={{ top: `${s.position.verticale}%`, left: `${s.position.horizontale}%`, width: 840 * k }}
      >
      <div
        className="text-center"
        style={{
          fontFamily,
          fontWeight: imp ? undefined : f.weight,
          fontSize: s.police.taille * k,
          lineHeight: 1.12,
          display: "-webkit-box",
          WebkitLineClamp: nbLignes(s),
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
          whiteSpace: nbLignes(s) > 1 ? "normal" : "nowrap",
          transition: "opacity 220ms, transform 220ms",
          ...blocStyle,
        }}
      >
        {words.map((w, i) => {
          const bare = w.replace(/[^\p{L}]/gu, "");
          const keyIdx = s.couleurs.motsCles && KEYWORDS.has(bare) && keyUsed < s.motsCles.maxParBloc ? keyUsed++ : -1;
          const isKey = keyIdx >= 0;
          const emph = isKey && s.miseEnValeur.actif;
          const karaoke = s.animations.mot === "karaoke";
          const visible = karaoke || i < shown;
          const current = progressive && i === shown - 1;
          const color = karaoke
            ? current
              ? isKey ? s.couleurs.principale : s.couleurs.texte
              : s.couleurs.inactif
            : emph ? s.miseEnValeur.couleur : isKey ? keyColors[keyIdx] : progressive && !current ? s.couleurs.inactif : s.couleurs.texte;
          const f2 = isKey && s.policeSecondaire.actif ? FONTS[s.policeSecondaire.font] : null;
          const wordAnim = current ? s.animations.mot : null;
          const emphAnim = emph ? s.miseEnValeur.animation : "aucune";
          // L'agrandissement des mots-clés prend de la place (taille de police) ; les animations, non (transform).
          const keyScale = isKey ? s.motsCles.echelle : 1;
          const scale = wordAnim === "pop" || emphAnim === "pop" ? 1.15 : emphAnim === "zoom" ? 1.1 : 1;
          const lift = wordAnim === "rebond" || emphAnim === "rebond" ? -6 * k : 0;
          return (
            <span
              key={`${block}-${i}`}
              style={{
                display: "inline-block",
                marginRight: "0.28em",
                fontSize: `${keyScale}em`,
                verticalAlign: "middle",
                color,
                ...(f2 ? { fontFamily: f2.css, fontWeight: 700 } : {}),
                textShadow: emph && !s.miseEnValeur.ombre ? "none" : shadow,
                WebkitTextStroke: stroke,
                paintOrder: "stroke fill",
                background: emph ? s.miseEnValeur.fond : undefined,
                borderRadius: emph ? 10 * k : undefined,
                padding: emph ? `0 ${10 * k}px` : undefined,
                opacity: visible ? 1 : 0,
                transition: `opacity ${s.animations.mot === "fondu" ? 120 : 0}ms, transform 180ms`,
                transform: `scale(${scale}) translateY(${lift}px)`,
              }}
            >
              {caseFn(clean(w))}
              {s.emojis && isKey ? " ✨" : ""}
            </span>
          );
        })}
      </div>
      </div>
      {width >= 120 && <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white/80">Aperçu 9:16</span>}
    </div>
  );
}

/** Charge une police importée (lien public du bucket « fonts ») pour l'aperçu. */
const loadedFonts = new Set<string>();
function useImportedFont(imp: { nom: string; url: string } | null) {
  useEffect(() => {
    if (!imp || loadedFonts.has(imp.url) || typeof FontFace === "undefined") return;
    loadedFonts.add(imp.url);
    new FontFace(imp.nom.replace(/'/g, ""), `url(${imp.url})`).load().then((face) => document.fonts.add(face)).catch(() => loadedFonts.delete(imp.url));
  }, [imp]);
}
