import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

/** Icône carrée : logomark blanc (non modifié) centré sur fond noir. */
export async function brandIcon(size: number, radius: number) {
  const data = await readFile(path.join(process.cwd(), "public/brand/Logomark_blanc.png"));
  const src = `data:image/png;base64,${data.toString("base64")}`;
  const w = Math.round(size * 0.72);
  const h = Math.round((w * 338) / 669); // ratio d'origine du logomark
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#000", borderRadius: radius }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={w} height={h} alt="" />
      </div>
    ),
    { width: size, height: size }
  );
}
