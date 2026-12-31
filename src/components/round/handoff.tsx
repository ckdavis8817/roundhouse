"use client";
import { ArrowRight, Undo2 } from "lucide-react";
import { useState } from "react";
import { ago, api } from "@/client/api";
import { Button, Card, inputClass, Notice } from "@/components/ui";
import { useStore } from "./store";

export function Handoff() {
  const { census, refresh, say } = useStore(), c = census!;
  const lead = c.me.role === "GROUP_LEAD", mine = c.patients.filter((p) => p.attending.id === c.me.id);
  const [skip, setSkip] = useState<Set<string>>(new Set()), [everyone, setEveryone] = useState(false), [note, setNote] = useState(""), [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const pool = lead && everyone ? c.patients : mine, going = pool.filter((p) => !skip.has(p.id));

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key); setErr("");
    try { say(await fn()); await refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  const send = (id: string, name: string) => run(id, async () => { await api("/api/handoffs", { json: { toId: id, encounterIds: going.filter((p) => p.attending.id !== id).map((p) => p.id), note: note || undefined } }); setNote(""); setSkip(new Set()); return `${name} has your patients. Enjoy the weekend.`; });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Hand off</h1>
      {err && <Notice>{err}</Notice>}
      {c.handoffs.map((h) => (
        <Card key={h.id} className="space-y-2">
          <p className="text-lg font-bold">{h.outgoing ? `${h.to} has ${h.stillOut} of your patients` : `You're covering ${h.stillOut} for ${h.from}`}</p>
          {h.note && <p className="whitespace-pre-line">{h.note}</p>}<p className="text-sm text-ink-2">{ago(h.at)}</p>
          <Button look={h.outgoing ? "go" : "plain"} busy={busy === h.id} onClick={() => void run(h.id, async () => { const r = await api<{ returned: number }>(`/api/handoffs/${h.id}/return`, { json: {} }); return `${r.returned} patient${r.returned === 1 ? "" : "s"} handed back`; })}><Undo2 /> {h.outgoing ? "Take them back" : `Give back to ${h.from}`}</Button>
        </Card>
      ))}

      {pool.length === 0 ? <p className="text-ink-2">You have no active patients to hand off.</p> : (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Give {going.length} {going.length === 1 ? "patient" : "patients"} to</h2>
          {c.partners.map((p) => <Button key={p.id} look="go" size="lg" className="w-full justify-between" disabled={!going.length || !!busy} busy={busy === p.id} onClick={() => void send(p.id, p.name)}><span>{p.name}{p.credential ? `, ${p.credential}` : ""}</span><ArrowRight /></Button>)}
          <p className="text-sm text-ink-2">Problems, allergies and last visit level go with them.</p>
          <textarea aria-label="Sign-out note" placeholder="Anything they should watch? (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputClass} py-2`} />
          {lead && <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="size-5 accent-go" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Include everyone in the group</label>}
          <ul className="divide-y rounded-xl border bg-card">
            {pool.map((p) => <li key={p.id}><label className="flex min-h-14 items-center gap-3 px-4 py-2"><input type="checkbox" className="size-5 accent-go" checked={!skip.has(p.id)} onChange={() => setSkip((s) => { const n = new Set(s); if (!n.delete(p.id)) n.add(p.id); return n; })} /><span className="w-16 font-bold tabular-nums">{p.room}</span><span className="min-w-0"><span className="block font-semibold">{p.patient.name}</span><span className="block truncate text-sm text-ink-2">{p.last?.codes.find((x) => x.kind === "CPT")?.code ?? "No visit yet"}{p.patient.allergies.length ? `. Allergic to ${p.patient.allergies.join(", ")}` : ""}</span></span></label></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
