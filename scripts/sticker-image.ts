import sharp from "sharp";

export type StickerData = { name: string; dob: string; sex: string; mrn: string; facility: string; room: string; admit: string; attending: string; ins: string; sub: string; grp?: string; ins2?: string; sub2?: string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Draws a synthetic hospital label. Every person on these is invented. */
export async function stickerPng(d: StickerData, opts: { smudge?: boolean; tilt?: number } = {}) {
  const rows: [string, number][] = [
    [d.facility.toUpperCase(), 34],
    [`NAME: ${d.name.toUpperCase()}`, 40],
    [opts.smudge ? "DOB:" : `DOB: ${d.dob}   SEX: ${d.sex}`, 34],
    [`MRN: ${d.mrn}   ROOM: ${d.room}`, 34],
    [`ADMIT: ${d.admit}   ATTENDING: ${d.attending}`, 30],
    [`PRIMARY INS: ${d.ins}`, 30],
    [`SUBSCRIBER ID: ${d.sub}${d.grp ? `   GROUP: ${d.grp}` : ""}`, 30],
    ...(d.ins2 ? ([[`SECONDARY INS: ${d.ins2}`, 30], [`SUBSCRIBER ID: ${d.sub2}`, 30]] as [string, number][]) : []),
  ];
  let y = 40;
  const lines = rows.map(([t, size]) => { y += size + 16; return `<text x="44" y="${y}" font-size="${size}" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif" fill="#111">${esc(t)}</text>`; }).join("");
  const bars = Array.from({ length: 60 }, (_, i) => `<rect x="${44 + i * 11}" y="${y + 30}" width="${2 + ((i * 7) % 6)}" height="56" fill="#111"/>`).join("");
  const h = y + 120;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="980" height="${h}"><rect width="980" height="${h}" fill="#fdfdfb"/><rect x="8" y="8" width="964" height="${h - 16}" rx="14" fill="none" stroke="#bbb" stroke-width="2"/>${lines}${bars}${opts.smudge ? `<ellipse cx="300" cy="190" rx="230" ry="26" fill="#8a8a86" opacity=".9"/>` : ""}</svg>`;
  return sharp(Buffer.from(svg)).rotate(opts.tilt ?? 0, { background: "#dfe3e0" }).png().toBuffer();
}
