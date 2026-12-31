import { useEffect, useState } from "react";
import { api } from "./api";
import { expireIfIdle, IDLE_MS, markActive, wipe } from "./queue";

const WARN_MS = 60_000;
export async function signOut() {
  await wipe().catch(() => {});
  await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  location.replace("/login");
}

/** Seconds left, once the last minute starts. Null otherwise. */
export function useIdleLock(): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    let last = Date.now(), saved = 0, pinged = Date.now(), done = false;
    const active = () => {
      last = Date.now();
      setLeft(null);
      if (last - saved > 10_000) { saved = last; void markActive().catch(() => {}); }
      // Reading and scrolling make no requests, so tell the server someone is still here.
      if (last - pinged > 4 * 60_000) { pinged = last; void api("/api/me").catch(() => {}); }
    };
    const check = () => {
      const rest = IDLE_MS - (Date.now() - last);
      if (rest <= 0 && !done) { done = true; void signOut(); } else setLeft(rest <= WARN_MS ? Math.ceil(rest / 1000) : null);
    };
    // Waking a sleeping phone must not count as activity before the clock has been checked.
    const wake = () => { if (!document.hidden) { check(); if (!done) void expireIfIdle(); } };
    const events = ["pointerdown", "keydown", "scroll", "input"] as const;
    const guard = () => { check(); if (!done) active(); };
    events.forEach((e) => addEventListener(e, guard, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", wake);
    const t = setInterval(check, 1000);
    return () => { events.forEach((e) => removeEventListener(e, guard, { capture: true })); document.removeEventListener("visibilitychange", wake); clearInterval(t); };
  }, []);
  return left;
}
