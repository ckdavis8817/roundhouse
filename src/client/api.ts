export class HttpError extends Error { constructor(public status: number, message: string, public body: Record<string, unknown> = {}) { super(message); } }
export class Offline extends Error { constructor() { super("No signal"); } }

/** `background` marks polling, which must not count as activity or as a new look at the data. */
export async function api<T = unknown>(url: string, opts: { method?: string; json?: unknown; body?: BodyInit; type?: string; background?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? (opts.json !== undefined || opts.body ? "POST" : "GET"), cache: "no-store",
      headers: { ...(opts.json !== undefined && { "content-type": "application/json" }), ...(opts.type && { "content-type": opts.type }), ...(opts.background && { "x-background": "1" }) },
      body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
    });
  } catch { throw new Offline(); }
  if ([502, 503, 504].includes(res.status)) throw new Offline();
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new HttpError(res.status, String(body.error ?? "That didn't work. Try again."), body);
  return body as T;
}

export const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const age = (dob: string) => { const d = new Date(`${dob}T00:00:00`), n = new Date(); return n.getFullYear() - d.getFullYear() - (n < new Date(n.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0); };
export const usDate = (ymd: string) => { const [y, m, d] = ymd.split("-"); return `${+m}/${+d}/${y}`; };
export const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : m < 2160 ? "yesterday" : `${Math.round(m / 1440)} days ago`; };
