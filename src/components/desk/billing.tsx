"use client";
import { ArrowLeft, Check, Download, FileOutput, MessageCircleQuestion, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ago, api, HttpError, money, usDate } from "@/client/api";
import { Badge, Button, Card, cn, inputClass, Notice, Sheet } from "@/components/ui";
import type { ChargeStatus } from "@/generated/prisma/enums";
import type { Superbill, Superbills } from "@/lib/services/billing";

const STAGES: [ChargeStatus, string][] = [["DRAFT", "With doctor"], ["SUBMITTED", "To verify"], ["FLAGGED_QUERY", "Question out"], ["VERIFIED", "Verified"], ["EXPORTED_TO_PMS", "Exported"]];
const EMPTY: Record<ChargeStatus, string> = {
  DRAFT: "Drafts stay private to the doctor until sent.", SUBMITTED: "All caught up. New charges land here on their own.", FLAGGED_QUERY: "No questions waiting on a doctor.",
  VERIFIED: "Nothing verified yet. Check a charge and it lands here, ready to export.", EXPORTED_TO_PMS: "No exports yet.",
};
type BatchRow = { id: string; at: string; by: string; count: number };

export function Billing() {
  const [stage, setStage] = useState<ChargeStatus>("SUBMITTED"), [data, setData] = useState<Superbills | null>(null), [open, setOpen] = useState<string | null>(null), [err, setErr] = useState(""), [done, setDone] = useState(""), [batches, setBatches] = useState<BatchRow[]>([]), [busy, setBusy] = useState(false), [fresh, setFresh] = useState<string | null>(null);
  const turn = useRef(0);
  const load = useCallback(async (background = false) => {
    const mine = ++turn.current;
    try { const d = await api<Superbills>(`/api/billing?status=${stage}`, { background }); if (mine === turn.current) { setData(d); setErr(""); } }
    catch (e) { if (e instanceof HttpError && e.status === 401) location.replace("/login"); else if (mine === turn.current) setErr("Lost the connection. Trying again."); }
  }, [stage]);
  useEffect(() => { setData((d) => d && { ...d, rows: [] }); void load(); const t = setInterval(() => { if (!document.hidden) void load(true); }, 5000); return () => clearInterval(t); }, [load]);
  const loadBatches = useCallback(() => api<BatchRow[]>("/api/exports").then(setBatches), []);
  useEffect(() => { if (stage === "EXPORTED_TO_PMS") loadBatches().catch(() => setErr("Couldn't load your exports. Refresh to try again.")); }, [stage, loadBatches]);

  async function exportAll() {
    setBusy(true);
    try { const b = await api<{ id: string; count: number }>("/api/exports", { json: {} });
      // Show the new batch only once it is in the list, so nobody downloads the previous one by mistake.
      setBatches([]); await loadBatches(); setFresh(b.id); setDone(`${b.count} charge${b.count > 1 ? "s" : ""} exported. Pick a file format.`); setStage("EXPORTED_TO_PMS"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  /** Work straight down the queue without coming back to the list. */
  const next = (id: string) => { const rows = data?.rows ?? [], i = rows.findIndex((r) => r.id === id); setOpen((rows[i + 1] ?? rows.find((r) => r.id !== id))?.id ?? null); void load(true); };

  if (open) return <Review key={open} id={open} onBack={() => { setOpen(null); void load(true); }} onDone={(msg, move) => { setDone(msg); if (move) next(open); else { setOpen(null); void load(true); } }} notice={done} />;
  const rows = data?.rows ?? [];
  return (
    <div className="space-y-5">
      <h1 className="sr-only">Superbills</h1>
      <div role="group" aria-label="Pipeline" className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card sm:grid-cols-5">
        {STAGES.map(([s, label]) => <button key={s} type="button" aria-pressed={stage === s} onClick={() => { setStage(s); setDone(""); }} className={cn("border-b-4 border-transparent px-4 py-3 text-left hover:bg-paper sm:border-r sm:border-r-line sm:last:border-r-0", stage === s && "border-b-go bg-paper")}><span className="block text-3xl font-extrabold tabular-nums">{data?.counts[s] ?? "–"}</span><span className="font-semibold text-ink-2">{label}</span></button>)}
      </div>
      {err && <Notice>{err}</Notice>}
      {done && <Notice tone="go">{done}</Notice>}
      {stage === "VERIFIED" && rows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-lg"><span className="font-bold">{money(rows.reduce((n, r) => n + r.totalCents, 0))}</span> ready to go</p><Button look="go" size="lg" busy={busy} onClick={() => void exportAll()}><FileOutput /> Export all {data!.counts.VERIFIED}</Button></div>}

      {stage === "EXPORTED_TO_PMS" ? <Batches rows={batches} fresh={fresh} onError={setErr} />
        : rows.length === 0 ? <p className="py-16 text-center text-lg text-ink-2">{data ? EMPTY[stage] : "Loading charges"}</p> : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[820px] text-left">
            <thead><tr className="border-b text-sm text-ink-2">{["Patient", "Visit", "Doctor", "Codes", "Sent"].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}<th className="px-4 py-2.5 text-right font-semibold">Est.</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} onClick={() => setOpen(r.id)} className="cursor-pointer border-b align-top last:border-0 hover:bg-paper">
                <td className="px-4 py-3"><button type="button" className="text-left font-bold underline-offset-4 hover:underline">{r.patient}</button>{r.question && <span className="mt-0.5 block max-w-xs text-sm">Asked: {r.question}</span>}</td>
                <td className="px-4 py-3 whitespace-nowrap">{usDate(r.dos)}<span className="block text-sm text-ink-2">{r.facility}</span></td>
                <td className="px-4 py-3">{r.provider}</td>
                <td className="px-4 py-3"><span className="font-semibold tabular-nums">{r.cpt.join(", ")}</span><span className="block text-sm text-ink-2 tabular-nums">{r.dx.join(", ")}</span></td>
                <td className="px-4 py-3 whitespace-nowrap">{r.submittedAt ? ago(r.submittedAt) : ""}</td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums">{money(r.totalCents)}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Batches({ rows, fresh, onError }: { rows: BatchRow[]; fresh: string | null; onError: (m: string) => void }) {
  const get = async (id: string, format: string, ext: string) => {
    const res = await fetch(`/api/exports/${id}?format=${format}`).catch(() => null);
    if (!res?.ok) { onError("That file didn't download. Try again."); return; }
    const url = URL.createObjectURL(await res.blob()), a = Object.assign(document.createElement("a"), { href: url, download: `roundhouse-${id}.${ext}` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  if (!rows.length) return <p className="py-16 text-center text-lg text-ink-2">{EMPTY.EXPORTED_TO_PMS}</p>;
  return <ul className="space-y-3">{rows.map((b) => (
    <li key={b.id} data-testid="batch" className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4", fresh === b.id && "border-2 border-go")}>
      <div><p className="text-lg font-bold">{b.count} charge{b.count > 1 ? "s" : ""}</p><p className="text-ink-2">{new Date(b.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}, {b.by}</p></div>
      <div className="flex flex-wrap gap-2">{[["csv", "CSV", "csv"], ["hl7", "HL7 DFT", "hl7"], ["x12", "837P JSON", "json"]].map(([f, label, ext]) => <Button key={f} onClick={() => void get(b.id, f, ext)}><Download /> {label}</Button>)}</div>
    </li>))}</ul>;
}

/** One-click questions that fit what is actually on the claim. */
function quickQuestions(s: Superbill) {
  const q: { text: string; code?: string }[] = [];
  for (const l of s.charge.lines) {
    if (l.kind === "ICD10" && /unspecified/i.test(l.label)) q.push({ text: `Can you be more specific than "${l.label}"?`, code: l.code });
    if (l.kind === "ICD10" && /\b(left|right|unspecified side)\b/i.test(l.label)) q.push({ text: `Please confirm the side: ${l.label}`, code: l.code });
    if (l.code === "99239") q.push({ text: "Clarify >30 min discharge time", code: l.code });
    if (l.code === "99291") q.push({ text: "Confirm critical care minutes, not counting procedures", code: l.code });
  }
  if (!s.charge.lines.some((l) => l.kind === "ICD10")) q.push({ text: "What diagnosis is this visit for?" });
  return [...q, { text: "Please confirm the date of service" }].slice(0, 5);
}

function Review({ id, onBack, onDone, notice }: { id: string; onBack: () => void; onDone: (msg: string, next: boolean) => void; notice: string }) {
  const [s, setS] = useState<Superbill | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(""), [asking, setAsking] = useState(false), [q, setQ] = useState(""), [code, setCode] = useState<string>(), [photo, setPhoto] = useState(0);
  useEffect(() => { let on = true; api<Superbill>(`/api/billing/${id}`).then((x) => on && setS(x), (e) => on && setErr(e.message)); return () => { on = false; }; }, [id]);
  const act = async (json: object, msg: string, next: boolean) => { setBusy(msg); try { await api(`/api/billing/${id}`, { json }); onDone(msg, next); } catch (e) { setErr((e as Error).message); setBusy(""); } };
  if (!s) return <div className="space-y-4"><Button look="ghost" onClick={onBack}><ArrowLeft /> Superbills</Button>{err ? <Notice>{err}</Notice> : <p className="py-16 text-center text-lg text-ink-2">Opening charge</p>}</div>;
  const c = s.charge, p = s.patient, cpt = c.lines.filter((l) => l.kind === "CPT"), dx = c.lines.filter((l) => l.kind === "ICD10"), notes = c.settled.filter((x) => x.reason || (x.status === "ACCEPTED" && x.severity === "REVENUE"));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button look="ghost" className="-ml-4" onClick={onBack}><ArrowLeft /> Superbills</Button>
        <h1 className="text-2xl font-bold">{p.name}</h1>
        <p className="text-ink-2">{usDate(c.dos)}, {s.facility}. {s.provider}</p>
        <div className="ml-auto flex flex-wrap gap-2">
          {c.status === "SUBMITTED" && <><Button size="lg" onClick={() => setAsking(true)}><MessageCircleQuestion /> Ask the doctor</Button><Button look="go" size="lg" busy={!!busy} onClick={() => void act({ action: "verify" }, `${p.name} verified`, true)}><Check /> Verify, next</Button></>}
          {c.status === "VERIFIED" && <Button size="lg" busy={!!busy} onClick={() => void act({ action: "unverify" }, `${p.name} moved back`, false)}><Undo2 /> Move back</Button>}
          {c.status === "FLAGGED_QUERY" && <Badge tone="leak" className="text-base">Waiting on the doctor</Badge>}
          {c.status === "EXPORTED_TO_PMS" && <Badge tone="go" className="text-base"><Check /> Exported</Badge>}
        </div>
      </div>
      {err && <Notice>{err}</Notice>}
      {notice && <p role="status" className="font-medium text-go">{notice}</p>}
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.1fr_1.2fr]" data-testid="split">
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">Label</h2>
          {s.photos.length ? <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <a href={s.photos[photo]} target="_blank" rel="noreferrer" className="block"><img src={s.photos[photo]} alt={`Hospital label for ${p.name}`} className="w-full rounded-lg border" /></a>
            {s.photos.length > 1 && <div className="flex gap-2">{s.photos.map((_, i) => <Button key={i} size="sm" look={i === photo ? "ink" : "plain"} onClick={() => setPhoto(i)}>{i + 1}</Button>)}</div>}
          </> : <p className="text-ink-2">No photo. This patient was added without a label.</p>}
          <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5">
            {([["Born", usDate(p.dob)], ["Gender", p.gender], ["MRN", p.mrn], ["Room", s.room], ["Admitted", usDate(s.admitDate)], ...p.insurance.flatMap((i, n) => [[n ? "Secondary" : "Primary", i.carrier], ["Member ID", i.id], ...(i.group ? [["Group", i.group]] : [])])] as [string, string | null][]).map(([k, v], i) => <div key={i} className="contents"><dt className="text-ink-2">{k}</dt><dd className={v ? "font-semibold" : "font-semibold text-stop"}>{v ?? "Missing"}</dd></div>)}
          </dl>
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">Note</h2>
          {c.soap ? (["subjective", "objective", "assessment", "plan"] as const).map((k) => <div key={k}><h3 className="font-semibold capitalize">{k}</h3><p className={c.soap![k] ? "whitespace-pre-line" : "text-ink-2"}>{c.soap![k] || "Not mentioned"}</p></div>) : <p className="text-ink-2">No note on this charge.</p>}
          {c.transcript && <details><summary className="font-semibold underline underline-offset-4">What the doctor said</summary><p className="mt-2">{c.transcript}</p></details>}
        </Card>
        <div className="space-y-4">
          <Card className="space-y-3" data-testid="claim">
            <div className="flex items-baseline justify-between"><h2 className="text-lg font-bold">Claim</h2><p><span className="text-xl font-extrabold tabular-nums">{money(c.totalCents)}</span> est.</p></div>
            {[["Services", cpt], ["Diagnoses", dx] ].map(([title, list]) => <div key={title as string}><h3 className="text-sm font-semibold text-ink-2">{title as string}</h3><ul className="divide-y">{(list as typeof cpt).map((l) => (
              <li key={l.code} className="flex gap-3 py-2"><div className="min-w-0 flex-1"><span className="font-bold tabular-nums">{[l.code, ...l.modifiers].join("-")}{l.units > 1 && ` x${l.units}`}</span> {l.label}{l.evidence && <span className="block text-sm text-ink-2">{l.evidence}</span>}</div>
                {c.status === "SUBMITTED" && <Button look="ghost" size="icon" className="-my-1.5" aria-label={`Ask about ${l.code}`} onClick={() => { setCode(l.code); setAsking(true); }}><MessageCircleQuestion /></Button>}</li>))}</ul></div>)}
          </Card>
          {(c.open.length > 0 || notes.length > 0) && <Card className="space-y-3"><h2 className="text-lg font-bold">Audit notes</h2>{[...c.open, ...notes].map((x) => <div key={x.id}><p className="font-semibold">{x.title}</p><p className="text-sm">{x.status === "ACCEPTED" ? `Doctor accepted, ${money(x.deltaCents)} est. recovered` : x.status === "DISMISSED" ? `Doctor kept it: ${x.reason}` : x.message}</p></div>)}</Card>}
          {s.queries.length > 0 && <Card className="space-y-3"><h2 className="text-lg font-bold">Questions</h2>{s.queries.map((x) => <div key={x.id}><p className="font-semibold">{x.question}</p><p>{x.answer ?? "No answer yet"}</p><p className="text-sm text-ink-2">{x.answeredAt ? `Answered ${ago(x.answeredAt)}` : `Asked ${ago(x.at)}`}</p></div>)}</Card>}
        </div>
      </div>
      <Sheet open={asking} onClose={() => { setAsking(false); setCode(undefined); }} title={`Ask ${s.provider}`}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void act({ action: "ask", question: q, code }, "Question sent", true); }}>
          <div className="flex flex-col items-start gap-2">{quickQuestions(s).map((x) => <Button key={x.text} className="h-auto py-2 text-left" busy={!!busy} onClick={() => void act({ action: "ask", question: x.text, code: x.code }, "Question sent", true)}>{x.text}</Button>)}</div>
          <label className="block font-semibold" htmlFor="ask">Or write your own{code && ` about ${code}`}</label>
          <textarea id="ask" rows={3} maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} className={`${inputClass} py-2`} />
          {err && <Notice>{err}</Notice>}
          <Button type="submit" look="go" size="lg" className="w-full" busy={!!busy} disabled={q.trim().length < 3}>Send to doctor</Button>
        </form>
      </Sheet>
    </div>
  );
}
