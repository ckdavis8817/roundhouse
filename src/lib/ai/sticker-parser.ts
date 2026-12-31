import type { Sticker } from "./types";

/** Turns OCR text from a hospital label or face sheet into fields. Anything unclear stays null. */
const LABELS = "patient name|patient|name|date of birth|dob|birth date|sex|gender|mrn|med rec(?:ord)?(?: no| #)?|medical record(?: number)?|facility|hospital|room\\/?(?:bed)?|rm|bed|admit(?:ted)?(?: date)?|admission date|adm|attending(?: physician)?|att|primary ins(?:urance)?|secondary ins(?:urance)?|insurance|ins|subscriber(?: id)?|member id|policy(?: #| no)?|group(?: #| no| id)?|grp|age|acct|account|fin";

const ymd = (s: string | null): string | null => {
  const m = s?.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})\b/), iso = s?.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  let y: number, mo: number, d: number;
  if (iso) [y, mo, d] = [+iso[1], +iso[2], +iso[3]];
  else if (m) { [mo, d, y] = [+m[1], +m[2], +m[3]]; if (y < 100) return null; } else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && y > 1900 ? dt.toISOString().slice(0, 10) : null;
};
const title = (s: string) => s.toLowerCase().replace(/(^|[\s'-])[a-z]/g, (c) => c.toUpperCase());

export function parseSticker(raw: string): Sticker {
  const text = raw.replace(/[|]/g, " ").replace(/[ \t]+/g, " ");
  // "LABEL: value", where the value runs to the next label or the end of the line.
  const get = (label: string, from = text) => from.match(new RegExp(`(?:^|[\\s])(?:${label})\\s*[:#]+\\s*(.+?)(?=\\s+(?:${LABELS})\\s*[:#]|\\n|$)`, "im"))?.[1].trim() || null;
  const s: Sticker = { firstName: null, lastName: null, dob: null, gender: null, mrn: null, facility: null, room: null, admitDate: null, attending: null, primaryCarrier: null, primarySubscriberId: null, primaryGroupId: null, secondaryCarrier: null, secondarySubscriberId: null };

  const name = get("patient name|patient|name") ?? text.match(/^\s*([A-Z][A-Z'’-]+,\s*[A-Z][A-Z'’-]+(?: [A-Z]\.?)?)\s*$/m)?.[1] ?? null;
  const parts = name?.match(/^([A-Za-z'’ -]{2,}),\s*([A-Za-z'’-]{2,})/);
  if (parts) { s.lastName = title(parts[1].trim()); s.firstName = title(parts[2]); }
  s.dob = ymd(get("date of birth|dob|birth date"));
  const sex = get("sex|gender")?.[0]?.toUpperCase();
  s.gender = sex === "F" || sex === "M" || sex === "X" ? sex : null;
  s.mrn = get("mrn|med rec(?:ord)?(?: no| #)?|medical record(?: number)?")?.match(/^[A-Z0-9-]{5,}/i)?.[0].toUpperCase() ?? null;
  s.facility = get("facility|hospital") ?? text.match(/^.*\b(?:hospital|medical center)\b.*$/im)?.[0].trim() ?? null;
  s.room = get("room\\/?(?:bed)?|rm")?.match(/^[A-Z0-9]+(?:[- ]?[A-Z0-9]+)?/i)?.[0].toUpperCase().replace(" ", "-") ?? null;
  s.admitDate = ymd(get("admit(?:ted)?(?: date)?|admission date|adm"));
  s.attending = get("attending(?: physician)?|att");

  const cut = text.search(/secondary ins/i);
  const first = cut > 0 ? text.slice(0, cut) : text, second = cut > 0 ? text.slice(cut) : "";
  const id = (from: string) => get("subscriber(?: id)?|member id|policy(?: #| no)?", from)?.match(/^[A-Z0-9-]{4,}/i)?.[0].toUpperCase() ?? null;
  s.primaryCarrier = get("primary ins(?:urance)?|insurance|ins", first);
  s.primarySubscriberId = id(first);
  s.primaryGroupId = get("group(?: #| no| id)?|grp", first)?.match(/^[A-Z0-9-]{2,}/i)?.[0].toUpperCase() ?? null;
  if (second) { s.secondaryCarrier = get("secondary ins(?:urance)?", second); s.secondarySubscriberId = id(second); }
  return s;
}
