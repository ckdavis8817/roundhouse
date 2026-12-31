"use client";
import { useEffect, useState } from "react";
import { ago, api, usDate } from "@/client/api";
import { Badge, Button, Card, inputClass, Notice } from "@/components/ui";
import type { Census } from "@/lib/services/census";
import type { Go } from "./app";
import { useStore } from "./store";

export function Questions({ go }: { go: Go }) {
  const { census } = useStore(), list = census!.queries;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{list.length ? `Billing needs ${list.length} answer${list.length > 1 ? "s" : ""}` : "No questions"}</h1>
      {!list.length && <p className="text-ink-2">When billing needs something, it shows up here. One tap to answer.</p>}
      {list.map((q) => <Question key={q.id} q={q} onOpen={census!.patients.some((p) => p.charge?.id === q.charge.id) ? () => go(`p/${census!.patients.find((p) => p.charge?.id === q.charge.id)!.id}`) : undefined} />)}
    </div>
  );
}

export function Question({ q, onOpen }: { q: Census["queries"][number]; onOpen?: () => void }) {
  const { refresh, say } = useStore();
  const [swaps, setSwaps] = useState<{ code: string; label: string }[]>([]), [text, setText] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { if (q.code) void api<typeof swaps>(`/api/codes?siblingsOf=${encodeURIComponent(q.code)}`, { background: true }).then(setSwaps).catch(() => {}); }, [q.code]);
  async function answer(a: string, swapTo?: string) {
    setBusy(true); setErr("");
    try { await api(`/api/queries/${q.id}`, { json: { answer: a, swapTo } }); say("Answered. Back to billing."); await refresh(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Card className="space-y-3" data-testid="question">
      <div className="flex justify-between gap-3 text-sm text-ink-2"><span className="font-semibold text-ink">{q.patient}</span><span>{usDate(q.charge.dos)}</span></div>
      <p className="text-xl font-bold leading-snug">{q.question}</p>
      <p className="text-sm text-ink-2">{q.askedBy}, {ago(q.at)}</p>
      <div className="flex flex-wrap gap-1.5">{q.charge.lines.map((l) => <Badge key={l.code} tone={l.code === q.code ? "leak" : "plain"}>{[l.code, ...l.modifiers].join("-")}</Badge>)}</div>
      {swaps.length > 0 && <div className="space-y-2"><p className="font-semibold">Change {q.code} to</p>{swaps.map((s) => <Button key={s.code} disabled={busy} onClick={() => void answer(`Changed to ${s.code}: ${s.label}`, s.code)} className="h-auto min-h-12 w-full justify-start py-2 text-left"><span className="shrink-0 font-bold tabular-nums">{s.code}</span><span className="font-medium">{s.label}</span></Button>)}</div>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void answer(text.trim()); }}><input aria-label="Reply" placeholder="Or reply in a few words" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} /><Button type="submit" look="go" busy={busy} disabled={!text.trim()}>Reply</Button></form>
      {err && <Notice>{err}</Notice>}
      {onOpen && <Button size="sm" look="ghost" onClick={onOpen}>Open the full charge</Button>}
    </Card>
  );
}
