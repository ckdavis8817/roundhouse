import { api, HttpError } from "./api";

/**
 * Offline queue. Every photo and dictation passes through here, signal or not.
 *
 * - Bodies are AES-GCM encrypted before they touch disk. The key is a non-extractable CryptoKey.
 * - An item is deleted as soon as the server has it. When the queue empties, the key goes too.
 * - After 15 idle minutes the key and the items are destroyed, sent or not.
 * What sits on disk in the clear: a random ID, the endpoint (which has an opaque encounter ID) and timestamps.
 */
export const IDLE_MS = 15 * 60_000;
type Item = { id: string; url: string; type: string; label: "photo" | "dictation"; at: number; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer; error?: string };
export type QueueState = { waiting: number; failed: { id: string; label: Item["label"]; error: string }[] };

let opening: Promise<IDBDatabase> | undefined;
const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open("rh-queue", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("items", { keyPath: "id" }); r.result.createObjectStore("meta"); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { opening = undefined; no(r.error); };
}));
async function tx<T>(mode: IDBTransactionMode, fn: (items: IDBObjectStore, meta: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const t = (await open()).transaction(["items", "meta"], mode);
  const r = fn(t.objectStore("items"), t.objectStore("meta"));
  return new Promise((ok, no) => { t.oncomplete = () => ok(r?.result as T); t.onerror = t.onabort = () => no(t.error); });
}
const all = async () => (await tx<Item[]>("readonly", (i) => i.getAll())).sort((a, b) => a.at - b.at);

const listeners = new Set<(s: QueueState) => void>();
export function onQueue(fn: (s: QueueState) => void) { listeners.add(fn); void publish(); return () => void listeners.delete(fn); }
async function publish() {
  const items = await all();
  const s: QueueState = { waiting: items.filter((i) => !i.error).length, failed: items.filter((i) => i.error).map((i) => ({ id: i.id, label: i.label, error: i.error! })) };
  listeners.forEach((f) => f(s));
}

/** Adding an item and retiring the key can't overlap, or an item could be left with no key. */
const withKey = <T>(fn: () => Promise<T>) => navigator.locks.request("rh-key", fn);

export async function wipe() {
  await withKey(() => tx("readwrite", (i, m) => { i.clear(); m.clear(); }));
  await publish();
}

/** Call before anything else reads the queue. Destroys what a closed or sleeping app could not. */
export async function expireIfIdle() {
  const last = await tx<number | undefined>("readonly", (_i, m) => m.get("active"));
  if (last && Date.now() - last > IDLE_MS) { await wipe(); return true; }
  return false;
}
export const markActive = () => tx("readwrite", (_i, m) => { m.put(Date.now(), "active"); });

/** One person per queue. A different sign-in on the same phone clears whatever was left. */
export async function claimQueue(userId: string) {
  const owner = await tx<string | undefined>("readonly", (_i, m) => m.get("owner"));
  if (owner && owner !== userId) await wipe();
  await tx("readwrite", (_i, m) => { m.put(userId, "owner"); m.put(Date.now(), "active"); });
}
export const queueOwner = () => tx<string | undefined>("readonly", (_i, m) => m.get("owner"));

export async function add(url: string, body: FormData | object, label: Item["label"], id: string = crypto.randomUUID()) {
  // Letting Response encode the form gives us the exact bytes to send later, boundary included.
  const r = body instanceof FormData ? new Response(body) : new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  const type = r.headers.get("content-type")!, plain = await r.arrayBuffer();
  await withKey(async () => {
    let key = await tx<CryptoKey | undefined>("readonly", (_i, m) => m.get("key"));
    if (!key) {
      const fresh = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await tx("readwrite", (_i, m) => { m.put(fresh, "key"); });
      key = fresh;
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
    await tx("readwrite", (i, m) => { i.put({ id, url, type, label, at: Date.now(), iv, data } satisfies Item); m.put(Date.now(), "active"); });
  });
  await publish();
  return id;
}

/** Still waiting here? False once the server has it. An item the server refused counts as still here. */
export const has = async (id: string) => !!(await tx<number>("readonly", (i) => i.count(id)));
export const discard = async (id: string) => { await tx("readwrite", (i) => { i.delete(id); }); await publish(); };

/** Send everything we can. Returns how many got through. Safe to call at any time, from any tab. */
export const flush = async (): Promise<number> => await navigator.locks.request("rh-flush", { ifAvailable: true }, async (lock) => {
  if (!lock) return 0;
  let sent = 0;
  for (;;) {
    const next = (await all()).find((i) => !i.error);
    if (!next) break;
    const key = await tx<CryptoKey | undefined>("readonly", (_i, m) => m.get("key"));
    if (!key) break;
    try {
      const body = await crypto.subtle.decrypt({ name: "AES-GCM", iv: next.iv }, key, next.data);
      await api(next.url, { method: "POST", body, type: next.type });
      await tx("readwrite", (i) => { i.delete(next.id); });
      sent++;
    } catch (e) {
      // No signal or signed out: leave it for later. Refused by the server: keep it and tell the doctor.
      if (!(e instanceof HttpError) || e.status === 401 || e.status >= 500 || e.status === 429) break;
      await tx("readwrite", (i) => { i.put({ ...next, error: e.message }); });
    }
    await publish();
  }
  await withKey(async () => { if (!(await tx<number>("readonly", (i) => i.count()))) await tx("readwrite", (_i, m) => { m.delete("key"); }); });
  await publish();
  return sent;
});
