/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

/**
 * Logos Oncue. (public/brand/). Jamais recolorés, étirés ni ombrés : seule la hauteur est fixée, la largeur suit.
 * - kind "full" : le mot « oncue. » (en-tête desktop, connexion, e-mails)
 * - kind "mark" : trois arcs et un point (favicon, mobile, petits formats)
 * - variant "white" sur fond sombre, "black" sur fond clair
 */
export function Logo({
  kind = "full",
  variant = "white",
  className,
}: {
  kind?: "full" | "mark";
  variant?: "white" | "black";
  className?: string;
}) {
  const color = variant === "white" ? "blanc" : "noir";
  const src = kind === "full" ? `/brand/Logo_Oncue_${color}.png` : `/brand/Logomark_${color}.png`;
  return <img src={src} alt="Oncue." className={cn("w-auto select-none", className ?? "h-6")} draggable={false} />;
}
