"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, HttpError, Offline } from "@/client/api";
import * as queue from "@/client/queue";
import type { Census, ChargeDto } from "@/lib/services/census";

type Store = {
  census: Census | null; online: boolean; queue: queue.QueueState; toast: string | null;
  say: (m: string) => void; refresh: () => Promise<void>;
  /** Save to the encrypted queue, then try to send right away. True when it reached the server. */
  send: (url: string, body: FormData | object, label: "photo" | "dictation", id?: string) => Promise<boolean>;
  act: (chargeId: string, action: object) => Promise<ChargeDto | null>;
};
const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [census, setCensus] = useState<Census | null>(null), [online, setOnline] = useState(true), [q, setQ] = useState<queue.QueueState>({ waiting: 0, failed: [] }), [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), first = useRef(true), latest = useRef(0);

  const say = useCallback((m: string) => { setToast(m); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(null), 4500); }, []);
  const load = useCallback(async (background: boolean) => {
    const n = ++latest.current;
    try {
      const c = await api<Census>("/api/census", { background });
      if (n !== latest.current) return; // A newer read already landed.
      if (first.current) { first.current = false; await queue.claimQueue(c.me.id); }
      setCensus(c); setOnline(true);
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) { await queue.wipe().catch(() => {}); location.replace("/login"); }
      else if (e instanceof HttpError && e.status === 403) location.replace("/");
      else if (e instanceof Offline) setOnline(false);
    }
  }, []);
  const refresh = useCallback(() => load(true), [load]);

  useEffect(() => {
    const off = queue.onQueue(setQ);
    const sync = async () => { const n = await queue.flush().catch(() => 0); if (n) say(`Back online. Sent ${n} saved item${n > 1 ? "s" : ""}.`); await load(true); };
    const down = () => setOnline(false), up = () => void sync();
    void queue.expireIfIdle().then(() => load(false)).then(() => queue.flush());
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
    addEventListener("offline", down); addEventListener("online", up);
    return () => { off(); removeEventListener("offline", down); removeEventListener("online", up); };
  }, [load, say]);

  // Look more often while something is being read, less often when quiet.
  const busy = !!census && (census.assets.some((a) => a.status === "PENDING" || a.status === "PROCESSING") || census.patients.some((p) => p.charge?.scribeStatus === "PENDING" || p.charge?.scribeStatus === "PROCESSING"));
  useEffect(() => {
    const t = setInterval(async () => { if (document.hidden) return; if (q.waiting) await queue.flush().catch(() => 0); await load(true); }, busy ? 1200 : 10_000);
    return () => clearInterval(t);
  }, [busy, load, q.waiting]);

  const store = useMemo<Store>(() => ({
    census, online, queue: q, toast, say, refresh,
    send: async (url, body, label, id) => {
      const key = await queue.add(url, body, label, id);
      // Another send may hold the line, so wait for this item, not for the flush.
      for (let i = 0; i < 8; i++) {
        await queue.flush().catch(() => 0);
        if (!(await queue.has(key))) { await load(true); return true; }
        if (!navigator.onLine) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      if (!navigator.onLine) setOnline(false);
      return false;
    },
    act: async (chargeId, action) => {
      try { const c = await api<ChargeDto>(`/api/charges/${chargeId}`, { json: action }); await load(true); return c; }
      catch (e) { if (e instanceof Offline) { setOnline(false); say("No signal. That needs a connection."); } else say((e as Error).message); await load(true); return null; }
    },
  }), [census, online, q, toast, say, refresh, load]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
