/** Nom de famille d'un fichier .ttf / .otf (table « name », id 16 puis 1), lu dans le navigateur. */
export function fontFamilyName(buf: ArrayBuffer): string | null {
  try {
    const v = new DataView(buf);
    const tables = v.getUint16(4);
    for (let i = 0; i < tables; i++) {
      const rec = 12 + 16 * i;
      const tag = String.fromCharCode(v.getUint8(rec), v.getUint8(rec + 1), v.getUint8(rec + 2), v.getUint8(rec + 3));
      if (tag !== "name") continue;
      const off = v.getUint32(rec + 8);
      const count = v.getUint16(off + 2);
      const storage = off + v.getUint16(off + 4);
      const names: Record<number, string> = {};
      for (let j = 0; j < count; j++) {
        const r = off + 6 + 12 * j;
        const platform = v.getUint16(r);
        const id = v.getUint16(r + 6);
        if (id !== 1 && id !== 16) continue;
        const len = v.getUint16(r + 8);
        const start = storage + v.getUint16(r + 10);
        let txt = "";
        if (platform === 0 || platform === 3) {
          for (let k = 0; k + 1 < len; k += 2) txt += String.fromCharCode(v.getUint16(start + k));
        } else {
          for (let k = 0; k < len; k++) txt += String.fromCharCode(v.getUint8(start + k));
        }
        if (txt.trim() && !names[id]) names[id] = txt.trim();
      }
      return names[16] || names[1] || null;
    }
  } catch {
    return null;
  }
  return null;
}
