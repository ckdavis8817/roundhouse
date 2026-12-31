"use client";
import { ArrowRightLeft, Camera, CloudOff, HelpCircle, LogOut, RefreshCw, TrendingUp, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { signOut, useIdleLock } from "@/client/idle";
import { discard, flush } from "@/client/queue";
import { Button, cn, Mark, Notice, Sheet } from "@/components/ui";
import { brand } from "@/config/brand";
import { Handoff } from "./handoff";
import { PatientList } from "./list";
import { PatientView } from "./patient";
import { Questions } from "./questions";
import { Scan } from "./scan";
import { StoreProvider, useStore } from "./store";

export type Go = (hash: string) => void;
export const RoundApp = () => <StoreProvider><Shell /></StoreProvider>;

/** Views live in the URL hash: the phone's back button works, and nothing needs the network to change screens. */
function useHash(): [string, Go] {
  const [h, set] = useState("");
  useEffect(() => { const f = () => { set(location.hash.slice(1)); scrollTo(0, 0); }; f(); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return [h, useCallback((x: string) => { location.hash = x; }, [])];
}

const TABS = [["", "Patients", Users], ["scan", "Scan", Camera], ["questions", "Questions", HelpCircle], ["handoff", "Hand off", ArrowRightLeft]] as const;

function Shell() {
  const { census, online, queue, toast, say, refresh } = useStore();
  const [hash, go] = useHash(), [menu, setMenu] = useState(false), left = useIdleLock();
  const [view, id] = hash.split("/");
  const patient = view === "p" ? census?.patients.find((p) => p.id === id) : undefined;
  const count = census?.queries.length ?? 0;

  return (
    <div className="mx-auto min-h-dvh max-w-2xl pb-28">
      <header className="flex items-center justify-between bg-ink px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-white">
        <button type="button" onClick={() => go("")} className="flex min-h-10 items-center gap-2 text-lg font-bold"><Mark /> {brand.name}</button>
        <button type="button" onClick={() => setMenu(true)} className="min-h-10 rounded-lg px-2 font-semibold underline-offset-4 hover:underline">{census?.me.name ?? "Account"}</button>
      </header>
      {(!online || queue.waiting > 0) && (
        <div role="status" data-testid="offline-bar" className="flex items-center justify-between gap-3 border-b bg-card px-4 py-2 font-medium">
          <span className="flex items-center gap-2"><CloudOff className="size-5" aria-hidden />{queue.waiting ? `${queue.waiting} saved on this phone${online ? ", sending" : ". Sends when signal is back."}` : "No signal. Photos and dictation still work."}</span>
          <Button size="sm" onClick={() => void flush().then(refresh)}><RefreshCw /> Try now</Button>
        </div>
      )}
      {queue.failed.map((f) => <div key={f.id} className="flex items-center justify-between gap-3 border-b bg-stop-soft px-4 py-2 text-stop"><span className="font-medium">One {f.label} didn&apos;t go through: {f.error}</span><Button size="sm" look="stop" onClick={() => void discard(f.id)}>Delete</Button></div>)}

      <main className="px-4 py-4">
        {view === "scan" ? <Scan go={go} />
          : !census ? (online ? <p className="py-16 text-center text-lg text-ink-2">Getting your list</p> : <NoSignal go={go} />)
          : view === "p" ? (patient ? <PatientView key={patient.id} p={patient} go={go} /> : <Gone go={go} />)
          : view === "questions" ? <Questions go={go} />
          : view === "handoff" ? <Handoff />
          : <PatientList go={go} />}
      </main>

      {view !== "p" && (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)]">
          <ul className="mx-auto grid max-w-2xl grid-cols-4">
            {TABS.map(([to, label, Icon]) => (
              <li key={to}><button type="button" aria-current={view === to ? "page" : undefined} onClick={() => go(to)} className={cn("relative flex min-h-16 w-full flex-col items-center justify-center gap-1 text-sm font-semibold text-ink-2", view === to && "text-go")}>
                <Icon className="size-6" strokeWidth={view === to ? 2.6 : 2} aria-hidden />{label}
                {to === "questions" && count > 0 && <span className="absolute left-1/2 top-1.5 ml-2 grid min-w-5 place-items-center rounded-full bg-leak px-1 text-xs font-bold text-ink">{count}<span className="sr-only"> open</span></span>}
              </button></li>
            ))}
          </ul>
        </nav>
      )}

      {toast && <div role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 font-medium text-white shadow-lg">{toast}</div>}
      {left !== null && <div role="alertdialog" aria-label="Still there?" className="fixed inset-0 z-50 grid place-items-center bg-ink/70 p-6"><div className="w-full max-w-sm rounded-2xl bg-card p-6 text-center"><p className="text-2xl font-bold">Locking in {left} seconds</p><p className="mt-2 text-ink-2">{queue.waiting ? `${queue.waiting} unsent item${queue.waiting > 1 ? "s" : ""} will be erased from this phone.` : "We sign you out after 15 minutes to protect patients."}</p><Button look="go" size="lg" className="mt-5 w-full">I&apos;m here</Button></div></div>}

      <Sheet open={menu} onClose={() => setMenu(false)} title={census?.me.name ?? "Account"}>
        <div className="space-y-3">
          {census?.me.group && <p className="text-ink-2">Call group: {census.me.group}</p>}
          {census?.me.role === "GROUP_LEAD" && <a href="/analytics" className="flex min-h-11 items-center gap-2 rounded-lg border px-4 font-semibold"><TrendingUp className="size-5" /> Group revenue</a>}
          {census?.pushKey && "PushManager" in globalThis && <Button className="w-full" onClick={() => void enablePush(census.pushKey!).then(() => say("Alerts are on for this phone"), () => say("Alerts are blocked in your browser settings"))}>Alert me when billing has a question</Button>}
          {queue.waiting > 0 && <Notice tone="leak">{queue.waiting} unsent item{queue.waiting > 1 ? "s" : ""} will be erased if you sign out now.</Notice>}
          <Button look="stop" className="w-full" onClick={() => void signOut()}><LogOut /> Sign out</Button>
        </div>
      </Sheet>
    </div>
  );
}

const NoSignal = ({ go }: { go: Go }) => <div className="space-y-4 py-10 text-center"><h1 className="text-2xl font-bold">No signal, no problem</h1><p className="text-ink-2">Your list comes back with your connection. You can keep scanning labels now. They stay encrypted on this phone until they send.</p><Button look="go" size="lg" onClick={() => go("scan")}><Camera /> Scan labels</Button></div>;
const Gone = ({ go }: { go: Go }) => <div className="space-y-4 py-10 text-center"><h1 className="text-2xl font-bold">Not on your list anymore</h1><p className="text-ink-2">This patient was discharged or handed to someone else.</p><Button onClick={() => go("")}>Back to patients</Button></div>;

async function enablePush(key: string) {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("denied");
  const reg = await navigator.serviceWorker.ready;
  const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  const res = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub) });
  if (!res.ok) throw new Error("failed");
}
