"use client";
import { ArrowLeft, Check, ChevronDown, Copy, DoorOpen, History, Mic, Plus, Send, Square, Star, TriangleAlert, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { age, api, HttpError, money, Offline, usDate } from "@/client/api";
import { Badge, Button, Card, cn, inputClass, Notice, Sheet } from "@/components/ui";
import { demoDictations } from "@/config/demo";
import type { CensusPatient, ChargeDto, SuggestionDto } from "@/lib/services/census";
import type { Go } from "./app";
import { Question } from "./questions";
import { useStore } from "./store";

const COMMON_MODS: [string, string][] = [["25", "Separate visit"], ["59", "Separate procedure"], ["57", "Decision for surgery"], ["26", "Reading only"], ["GC", "With resident"]];
const EM = /^992(2[1-3]|3[1-9])$/;
const DISCHARGE_LINE = /\s*Discharging today\. Spent \d+ minutes on discharge\./g;

export function PatientView({ p, go }: { p: CensusPatient; go: Go }) {
  const { census, act, refresh, say } = useStore(), c = p.charge;
  const [adding, setAdding] = useState(false), [leaving, setLeaving] = useState(false), [photo, setPhoto] = useState(false), [busy, setBusy] = useState("");
  const autoAccept = useRef(false);
  const editable = !c || c.status === "DRAFT" || c.status === "FLAGGED_QUERY", q = census!.queries.find((x) => x.charge.id === c?.id);
  const fromRadar = () => sessionStorage.getItem("rh-radar") === "1";

  useEffect(() => { void api(`/api/encounters/${p.id}/view`, { method: "POST" }).catch(() => {}); }, [p.id]);
  // Discharge is one tap: once the time is on record, take the codes it supports.
  useEffect(() => {
    if (!autoAccept.current || !c?.proposal || c.scribeStatus !== "DONE") return;
    autoAccept.current = false;
    void act(c.id, { type: "acceptProposal", codes: c.proposal.codes.map((x) => x.code) });
  }, [c, act]);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try { await fn(); } catch (e) { say(e instanceof Offline ? "No signal. Dictation still works." : (e as Error).message); } finally { setBusy(""); }
  };
  const open = async (evolve = false) => { const { id } = await api<{ id: string }>(`/api/encounters/${p.id}/charge`, { json: { evolve, fromRadar: fromRadar() } }); await refresh(); return id; };
  // Until the suggested codes are used, "no code yet" is noise: the answer is the card above it.
  const waiting = !!c?.proposal?.codes.length && c.scribeStatus === "DONE" && !c.lines.length;
  const alerts = (c?.open ?? []).filter((s) => !(waiting && s.rule.startsWith("NO_")));
  const blocking = alerts.filter((s) => s.severity !== "INFO"), jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  async function submit() {
    setBusy("submit");
    try {
      await api(`/api/charges/${c!.id}`, { json: { type: "submit" } });
      await refresh();
      say(`Sent. ${money(c!.totalCents)} estimated.`);
      go("");
    } catch (e) {
      say(e instanceof Offline ? "No signal. Your draft is safe. Send it when you're back." : (e as Error).message);
      if (e instanceof HttpError) { await refresh(); document.getElementById("audit")?.scrollIntoView({ behavior: "smooth", block: "center" }); }
    } finally { setBusy(""); }
  }

  return (
    <div className={cn("space-y-4", c && editable && "pb-10")}>
      <div className="flex items-start gap-2">
        <Button look="ghost" size="icon" aria-label="Back to patients" className="-ml-3" onClick={() => go("")}><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold leading-tight">{p.patient.name}</h1>
          <p className="text-ink-2">{p.room ?? "No room"}, day {p.hospitalDay}. {age(p.patient.dob)}{p.patient.gender ?? ""}, born {usDate(p.patient.dob)}. MRN {p.patient.mrn ?? "missing"}</p>
          <p className={cn("font-semibold", p.patient.allergies.length ? "text-stop" : "text-ink-2")}>{p.patient.allergies.length ? `Allergic to ${p.patient.allergies.join(", ")}` : "No allergies listed"}</p>
        </div>
        {p.photoId && <Button size="sm" onClick={() => setPhoto(true)}>Label</Button>}
      </div>

      {p.billedBy && !c && <Notice tone="go">{p.billedBy} already sent a charge for today.</Notice>}
      {p.priorStay && <p className="rounded-lg bg-ink/5 px-3 py-2"><History className="mr-1.5 inline size-4 align-[-2px]" aria-hidden />Last here {usDate(p.priorStay.discharged)} for {p.priorStay.problems.map((x) => x.label.toLowerCase()).join(", ") || "reasons not listed"}</p>}
      {q && <Question q={q} />}

      {!c && (
        <div className="grid grid-cols-2 gap-3">
          {p.last && <Button size="lg" className="h-auto min-h-20 flex-col gap-1 px-2 py-3 text-base" busy={busy === "evolve"} onClick={() => void run("evolve", () => open(true))}><span className="flex items-center gap-2"><Copy /> Copy and update</span><span className="text-sm font-medium text-ink-2">Start from {usDate(p.last.dos)}</span></Button>}
          <Button size="lg" className={cn("h-auto min-h-20 flex-col gap-1 px-2 py-3 text-base", !p.last && "col-span-2")} onClick={() => setLeaving(true)}><span className="flex items-center gap-2"><DoorOpen /> Discharge</span><span className="text-sm font-medium text-ink-2">Codes and closes the stay</span></Button>
        </div>
      )}

      {c && !editable && (
        <Card className="space-y-3 border-go">
          <p className="flex items-center gap-2 text-xl font-bold text-go"><Check className="size-6" aria-hidden /> {c.status === "SUBMITTED" ? "Sent to billing" : c.status === "VERIFIED" ? "Verified by billing" : "Exported"}</p>
          {c.status === "SUBMITTED" && <Button size="sm" onClick={() => void act(c.id, { type: "recall" })}><Undo2 /> Pull it back</Button>}
        </Card>
      )}

      {editable && <Dictate p={p} fromRadar={fromRadar} />}
      {c && editable && c.proposal && c.scribeStatus === "DONE" && <ProposalCard key={JSON.stringify(c.proposal.codes)} c={c} onUse={(codes) => run("use", () => act(c.id, { type: "acceptProposal", codes }))} busy={busy === "use"} />}
      {c && alerts.length > 0 && editable && <section id="audit" aria-label="Before you send" className="space-y-3">{[...alerts].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]).map((s) => <Alert key={s.id} s={s} charge={c} onAdd={() => setAdding(true)} />)}</section>}
      {c && <Lines c={c} editable={editable} onAdd={() => setAdding(true)} />}
      {c && editable && !c.lines.some((l) => l.code === "99238" || l.code === "99239") && <Button className="w-full" onClick={() => setLeaving(true)}><DoorOpen /> Going home today</Button>}
      {c?.soap && <Soap c={c} editable={editable} />}
      {p.last?.transcript && <details className="rounded-xl border bg-card px-4 py-3"><summary className="flex min-h-8 items-center justify-between font-bold">Last visit, {usDate(p.last.dos)}<ChevronDown className="size-5" aria-hidden /></summary><p className="mt-2">{p.last.transcript}</p><p className="mt-2 text-sm text-ink-2">{p.last.by}. {p.last.codes.map((x) => x.code).join(", ")}</p></details>}
      {p.patient.insurance.length > 0 && <p className="text-sm text-ink-2">{p.patient.insurance.map((i) => `${i.carrier} ${i.id ?? ""}`).join(". ")}</p>}

      {c && editable && c.status === "DRAFT" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-2xl items-center gap-4 px-4 py-3">
            <div className="min-w-0"><p className="text-2xl font-extrabold leading-none tabular-nums">{money(c.totalCents)}</p><p className="text-sm text-ink-2">estimated</p></div>
            {waiting ? <Button look="ink" size="lg" className="flex-1" onClick={() => jump("proposal")}>Review codes</Button>
              : blocking.length ? <Button look="leak" size="lg" className="flex-1" onClick={() => jump("audit")}><TriangleAlert /> {blocking.length} to settle</Button>
              : <Button look="go" size="lg" className="flex-1" busy={busy === "submit"} disabled={c.scribeStatus === "PENDING" || c.scribeStatus === "PROCESSING"} onClick={() => void submit()}><Send /> Send charge</Button>}
          </div>
        </div>
      )}

      <AddCode open={adding} onClose={() => setAdding(false)} have={c?.lines.map((l) => l.code) ?? []} onPick={(code) => run("add", async () => { await act(c?.id ?? (await open()), { type: "addCode", code }); })} />
      <Discharge open={leaving} onClose={() => setLeaving(false)} p={p} onSaved={() => { autoAccept.current = true; setLeaving(false); }} fromRadar={fromRadar} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <Sheet open={photo} onClose={() => setPhoto(false)} title="Patient label" wide>{p.photoId && <img src={`/api/assets/${p.photoId}/pages/0`} alt={`Hospital label for ${p.patient.name}`} className="w-full rounded-lg border" />}</Sheet>
    </div>
  );
}
const ORDER = { BLOCK: 0, REVENUE: 1, WARN: 2, INFO: 3 } as const;

function Dictate({ p, fromRadar }: { p: CensusPatient; fromRadar: () => boolean }) {
  const { census, send, say } = useStore(), c = p.charge, saved = c?.transcript ?? "";
  const [text, setText] = useState(saved), [state, setState] = useState<"idle" | "live" | "sim" | "saving">("idle"), [secs, setSecs] = useState(0), [held, setHeld] = useState(false), [sim, setSim] = useState(false);
  const rec = useRef<MediaRecorder>(null), timer = useRef<ReturnType<typeof setInterval>>(undefined), box = useRef<HTMLTextAreaElement>(null), known = useRef(saved);
  const reading = c?.scribeStatus === "PENDING" || c?.scribeStatus === "PROCESSING", sample = census!.demo ? demoDictations[p.patient.mrn ?? ""] : undefined;
  // Take in words saved elsewhere, unless the doctor is in the middle of typing.
  useEffect(() => { if (saved !== known.current) { setText((t) => (t === known.current || !t ? saved : t)); known.current = saved; setHeld(false); } }, [saved]);
  useEffect(() => () => { clearInterval(timer.current); if (rec.current?.state === "recording") { rec.current.onstop = null; rec.current.stop(); } rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);

  const url = `/api/encounters/${p.id}/dictate`, dos = census!.today;
  async function save(body: FormData | object) {
    setState("saving");
    try { if (!(await send(url, body, "dictation"))) { setHeld(true); say("Saved on this phone. Sends when signal is back."); } } catch { say("This phone couldn't save that. Copy your text before leaving."); }
    setState("idle");
  }
  // With no signal we can't see what the server already has, so add to it instead of replacing it.
  const saveText = () => save({ text: text.trim(), dos, mode: navigator.onLine ? "replace" : "append", fromRadar: fromRadar() });

  async function record() {
    if (!census!.speechReady) {
      if (!sample) { box.current?.focus(); say("No speech service is connected yet. Type your summary."); return; }
      setState("sim"); setSim(true); setText("");
      const words = sample.split(" "); let i = 0;
      timer.current = setInterval(() => { i += 2; setText(words.slice(0, i).join(" ")); if (i >= words.length) { clearInterval(timer.current); setState("idle"); } }, 45);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), r = new MediaRecorder(stream), chunks: Blob[] = [];
      rec.current = r; r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => { clearInterval(timer.current); stream.getTracks().forEach((t) => t.stop()); const type = r.mimeType.split(";")[0], f = new FormData(); f.set("dos", dos); f.set("mode", "append"); f.set("audio", new Blob(chunks, { type }), `bedside.${type.includes("mp4") ? "mp4" : "webm"}`); void save(f); };
      r.start(); setState("live"); setSecs(0);
      timer.current = setInterval(() => setSecs((s) => { if (s >= 119) r.stop(); return s + 1; }), 1000);
    } catch { say("Allow the microphone to dictate, or type instead."); }
  }
  const dirty = text.trim() !== saved.trim() && text.trim().length > 2;
  return (
    <Card className={cn("space-y-3", c?.copied && !c.evolved && "border-2 border-leak")}>
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{c?.copied && !c.evolved ? "What changed today?" : "What did you do today?"}</h2>{sim && <Badge>Simulated dictation</Badge>}</div>
      <textarea ref={box} aria-label="Bedside summary" rows={text ? 6 : 3} value={text} readOnly={state === "sim"} onChange={(e) => setText(e.target.value)} placeholder="Day 3 for heart failure. Lungs clearer, switching to oral Lasix. Spent 35 minutes total." className={`${inputClass} py-2 leading-relaxed`} />
      <div className="flex gap-3">
        {state === "live" ? <Button look="stop" size="lg" className="flex-1" onClick={() => rec.current?.stop()}><Square /> Stop, {secs}s</Button>
          : <Button look={dirty ? "plain" : "ink"} size="lg" className="flex-1" disabled={state !== "idle"} onClick={() => void record()}><Mic /> {saved ? "Say more" : "Dictate"}</Button>}
        {dirty && state !== "live" && state !== "sim" && <Button look="go" size="lg" className="flex-1" busy={state === "saving"} onClick={() => void saveText()}>Write my note</Button>}
      </div>
      {reading && <p role="status" className="font-medium text-ink-2">Writing your note and checking codes</p>}
      {held && !reading && <Notice tone="leak">Saved on this phone, encrypted. It sends by itself when signal is back.</Notice>}
      {c?.scribeStatus === "FAILED" && <Notice>{c.scribeError} <button type="button" className="underline" onClick={() => void saveText()}>Try again</button></Notice>}
    </Card>
  );
}

function ProposalCard({ c, onUse, busy }: { c: ChargeDto; onUse: (codes: string[]) => void; busy: boolean }) {
  const pr = c.proposal!, have = new Set(c.lines.map((l) => l.code)), mine = c.lines.find((l) => EM.test(l.code));
  // The visit level already on the charge wins here. The audit below speaks up if the note says otherwise.
  const fresh = pr.codes.filter((x) => !have.has(x.code) && !(mine && EM.test(x.code) && mine.code.slice(0, 4) === x.code.slice(0, 4)));
  const [off, setOff] = useState<Set<string>>(new Set());
  if (!fresh.length) return null;
  const picked = fresh.filter((x) => !off.has(x.code));
  return (
    <Card className="space-y-3 border-2 border-go" id="proposal" data-testid="proposal">
      <h2 className="text-lg font-bold">Your words support</h2>
      <ul className="divide-y">
        {fresh.map((x) => <li key={x.code}><label className="flex gap-3 py-2.5"><input type="checkbox" className="mt-1 size-5 shrink-0 accent-go" checked={!off.has(x.code)} onChange={() => setOff((s) => { const n = new Set(s); if (!n.delete(x.code)) n.add(x.code); return n; })} /><span className="min-w-0"><span className="font-bold tabular-nums">{x.code}{x.units > 1 && ` x${x.units}`}</span> <span className="font-medium">{x.label}</span><span className="block text-sm text-ink-2">{x.kind === "CPT" && EM.test(x.code) ? x.evidence : `"${x.evidence}"`}</span></span></label></li>)}
      </ul>
      {pr.level.elements.length > 0 && fresh.some((x) => EM.test(x.code)) && (
        <details><summary className="min-h-8 font-semibold underline underline-offset-4">Why {pr.level.code}</summary>
          <dl className="mt-2 space-y-1.5 text-sm">{pr.level.elements.map((e) => <div key={e.name} className="grid grid-cols-[5rem_1fr] gap-2"><dt className="font-semibold">{e.name}</dt><dd><span className="font-semibold capitalize">{e.level}.</span> {e.why}</dd></div>)}<div className="grid grid-cols-[5rem_1fr] gap-2"><dt className="font-semibold">Time</dt><dd>{pr.level.minutes ? `${pr.level.minutes} minutes total` : "Not stated"}</dd></div></dl>
          <p className="mt-2 text-sm text-ink-2">Two of the three set the level, or total time if that supports more.</p></details>
      )}
      {pr.uncertain.length > 0 && <p className="text-sm">Left out because you said it was uncertain: {pr.uncertain.map((u) => u.label).join(", ")}.</p>}
      <Button look="go" size="lg" className="w-full" busy={busy} disabled={!picked.length} onClick={() => onUse(picked.map((x) => x.code))}><Check /> Use {picked.length === fresh.length ? "these" : picked.length} code{picked.length === 1 ? "" : "s"}</Button>
    </Card>
  );
}

function Alert({ s, charge, onAdd }: { s: SuggestionDto; charge: ChargeDto; onAdd: () => void }) {
  const { act } = useStore();
  const [why, setWhy] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const go = async (a: object) => { setBusy(true); await act(charge.id, a); setBusy(false); };
  const money$ = s.deltaCents ? `${s.deltaCents > 0 ? "+" : "-"}${money(Math.abs(s.deltaCents))} est.` : "";
  const fix = s.suggestedModifier ? `Add -${s.suggestedModifier}` : s.suggestedCode ? (s.currentCode ? `Change to ${s.suggestedCode}` : `Add ${s.suggestedCode}`) : `Remove ${s.currentCode}`;
  if (s.severity === "INFO") return <p className="px-1 text-ink-2"><span className="font-semibold text-ink">{s.title}.</span> {s.message}</p>;
  return (
    <Card data-testid={`alert-${s.rule}`} className={cn("space-y-3 border-2", s.severity === "REVENUE" ? "border-leak bg-leak-soft" : s.severity === "BLOCK" ? "border-stop" : "border-ink/40")}>
      <div className="flex items-start justify-between gap-3"><h3 className="text-lg font-bold leading-snug">{s.title}</h3>{s.severity === "REVENUE" && <span className="shrink-0 rounded-md bg-leak px-2 py-1 font-extrabold tabular-nums">{money$}</span>}</div>
      <p>{s.message}{s.severity !== "REVENUE" && money$ ? ` (${money$})` : ""}</p>
      {s.evidence.length > 0 && <ul className="space-y-1 text-sm">{s.evidence.map((e) => <li key={e}>&ldquo;{e}&rdquo;</li>)}</ul>}
      {why === null ? (
        <div className="flex flex-wrap gap-3">
          {s.fixable && <Button look={s.severity === "REVENUE" ? "ink" : "go"} busy={busy} onClick={() => void go({ type: "accept", suggestionId: s.id })}>{fix}</Button>}
          {!s.fixable && (s.rule.startsWith("NO_") || s.rule === "UNSPECIFIED") && s.rule !== "NO_TEACHING_STATEMENT" && <Button look="go" onClick={onAdd}><Plus /> Add a code</Button>}
          {s.severity !== "BLOCK" && <Button disabled={busy} onClick={() => (s.severity === "WARN" ? setWhy("") : void go({ type: "dismiss", suggestionId: s.id }))}>{s.severity === "REVENUE" ? `Keep ${s.currentCode ?? "it as is"}` : "It's right as is"}</Button>}
        </div>
      ) : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void go({ type: "dismiss", suggestionId: s.id, reason: why }); }}>
          <label className="font-semibold" htmlFor={`why-${s.id}`}>Why? Your biller will see this.</label><input id={`why-${s.id}`} autoFocus required value={why} onChange={(e) => setWhy(e.target.value)} className={inputClass} />
          <div className="flex gap-3"><Button type="submit" look="go" busy={busy} disabled={!why.trim()}>Keep it</Button><Button onClick={() => setWhy(null)}>Back</Button></div>
        </form>
      )}
    </Card>
  );
}

function Lines({ c, editable, onAdd }: { c: ChargeDto; editable: boolean; onAdd: () => void }) {
  const { act } = useStore(), [open, setOpen] = useState<string | null>(null);
  const group = (kind: "CPT" | "ICD10", title: string) => {
    const list = c.lines.filter((l) => l.kind === kind);
    return list.length > 0 && (
      <div><h3 className="px-4 pt-3 text-sm font-semibold text-ink-2">{title}</h3>
        <ul className="divide-y">{list.map((l) => (
          <li key={l.code} className="px-4 py-2.5">
            <div className="flex items-start gap-3">
              <button type="button" disabled={!editable || kind === "ICD10"} aria-expanded={kind === "CPT" ? open === l.code : undefined} onClick={() => setOpen(open === l.code ? null : l.code)} className="min-w-0 flex-1 text-left"><span className="font-bold tabular-nums">{[l.code, ...l.modifiers].join("-")}{l.units > 1 && ` x${l.units}`}</span> <span>{l.label}</span>{kind === "CPT" && editable && <span className="block text-sm font-semibold text-go">Modifiers and units</span>}</button>
              {kind === "CPT" && <span className="font-semibold tabular-nums">{money(l.feeCents * l.units)}</span>}
              {editable && <Button look="ghost" size="icon" className="-my-1.5 -mr-3" aria-label={`Remove ${l.code}`} onClick={() => void act(c.id, { type: "removeCode", code: l.code })}><X /></Button>}
            </div>
            {open === l.code && editable && kind === "CPT" && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {COMMON_MODS.map(([m, what]) => <Button key={m} size="sm" aria-pressed={l.modifiers.includes(m)} look={l.modifiers.includes(m) ? "ink" : "plain"} onClick={() => void act(c.id, { type: "toggleModifier", code: l.code, modifier: m })}>-{m} {what}</Button>)}
                <label className="flex items-center gap-2 text-sm font-semibold">Units<input type="number" min={1} max={20} defaultValue={l.units} className={`${inputClass} w-20`} onBlur={(e) => { const units = Number(e.target.value); if (units >= 1 && units <= 20 && units !== l.units) void act(c.id, { type: "setUnits", code: l.code, units }); }} /></label>
              </div>
            )}
          </li>
        ))}</ul>
      </div>
    );
  };
  return <section aria-label="Charge" data-testid="lines" className="overflow-hidden rounded-xl border bg-card">{group("CPT", "Visits and procedures")}{group("ICD10", "Diagnoses, sickest first")}{!c.lines.length && <p className="px-4 pt-4 text-ink-2">Nothing on this charge yet.</p>}{editable && <div className="p-3"><Button className="w-full" onClick={onAdd}><Plus /> Add a code</Button></div>}</section>;
}

const PARTS = ["subjective", "objective", "assessment", "plan"] as const;
function Soap({ c, editable }: { c: ChargeDto; editable: boolean }) {
  const { act, say } = useStore(), [edit, setEdit] = useState(false), [v, setV] = useState(c.soap!);
  const text = PARTS.filter((k) => c.soap![k]).map((k) => `${k.toUpperCase()}:\n${c.soap![k]}`).join("\n\n");
  return (
    <Card className="space-y-3" data-testid="soap">
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Progress note</h2><div className="flex gap-2">{editable && !edit && <Button size="sm" onClick={() => { setV(c.soap!); setEdit(true); }}>Edit</Button>}<Button size="sm" onClick={() => void navigator.clipboard.writeText(text).then(() => say("Copied. Paste it into the hospital chart, then clear your clipboard."), () => say("Your browser blocked copying"))}><Copy /> Copy</Button></div></div>
      {PARTS.map((k) => edit ? <label key={k} className="block"><span className="mb-1 block font-semibold capitalize">{k}</span><textarea rows={3} className={`${inputClass} py-2`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
        : <div key={k}><h3 className="font-semibold capitalize">{k}</h3><p className={c.soap![k] ? "" : "text-ink-2"}>{c.soap![k] || "Not mentioned"}</p></div>)}
      {edit && <div className="flex gap-3"><Button look="go" onClick={() => void act(c.id, { type: "saveSoap", soap: { subjective: v.subjective, objective: v.objective, assessment: v.assessment, plan: v.plan } }).then((r) => { if (r) setEdit(false); })}>Save note</Button><Button onClick={() => setEdit(false)}>Cancel</Button></div>}
    </Card>
  );
}

type Hit = { code: string; kind: "ICD10" | "CPT"; label: string };
function AddCode({ open, onClose, have, onPick }: { open: boolean; onClose: () => void; have: string[]; onPick: (code: string) => Promise<unknown> }) {
  const { census, refresh } = useStore(), [q, setQ] = useState(""), [hits, setHits] = useState<Hit[] | null>(null), [err, setErr] = useState("");
  const favs = new Set(census!.favorites.map((f) => f.code));
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    let live = true;
    const t = setTimeout(() => void api<Hit[]>(`/api/codes?q=${encodeURIComponent(q)}`).then((h) => { if (live) { setHits(h); setErr(""); } }, (e) => { if (live) setErr(e.message); }), 180);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const star = (code: string) => void api("/api/favorites", { json: { code, on: !favs.has(code) } }).then(refresh, () => setErr("Couldn't save that"));
  const row = (h: Hit) => { const on = have.includes(h.code); return <li key={h.code} className="flex items-center"><button type="button" disabled={on} onClick={() => void onPick(h.code)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 text-left disabled:text-ink-2"><span className="w-20 shrink-0 font-bold tabular-nums">{h.code}</span><span>{h.label}</span>{on && <Check className="ml-auto size-5 shrink-0 text-go" aria-label="Added" />}</button><Button look="ghost" size="icon" aria-label={favs.has(h.code) ? `Unstar ${h.code}` : `Star ${h.code}`} aria-pressed={favs.has(h.code)} onClick={() => star(h.code)}><Star className={favs.has(h.code) ? "fill-leak text-leak" : ""} /></Button></li>; };
  return (
    <Sheet open={open} onClose={() => { onClose(); setQ(""); }} title="Add a code">
      <input aria-label="Search codes" type="search" placeholder="Say it plainly: kidney failure, central line" value={q} onChange={(e) => setQ(e.target.value)} className={inputClass} />
      {err && <div className="mt-3"><Notice>{err}</Notice></div>}
      {hits ? (hits.length ? <ul className="mt-2 divide-y">{hits.map(row)}</ul> : <p className="py-6 text-ink-2">No match. Try a symptom, an abbreviation or the code itself.</p>)
        : <>{census!.favorites.length > 0 && <><h3 className="mt-4 font-bold">Your stars</h3><ul className="divide-y">{census!.favorites.map(row)}</ul></>}<h3 className="mt-4 font-bold">Common in your specialty</h3><ul className="divide-y">{census!.specialtyPicks.filter((h) => !favs.has(h.code)).slice(0, 40).map(row)}</ul></>}
    </Sheet>
  );
}

function Discharge({ open, onClose, p, onSaved, fromRadar }: { open: boolean; onClose: () => void; p: CensusPatient; onSaved: () => void; fromRadar: () => boolean }) {
  const { census, send, say } = useStore(), [min, setMin] = useState(""), [busy, setBusy] = useState(false), n = Number(min);
  async function save() {
    setBusy(true);
    const line = `Discharging today. Spent ${n} minutes on discharge.`, before = (p.charge?.transcript ?? "").replace(DISCHARGE_LINE, "").trim();
    const ok = await send(`/api/encounters/${p.id}/dictate`, { text: navigator.onLine ? `${before} ${line}`.trim() : line, dos: census!.today, mode: navigator.onLine ? "replace" : "append", fromRadar: fromRadar() }, "dictation").catch(() => false);
    setBusy(false);
    if (ok) onSaved(); else { onClose(); say("Saved on this phone. Sends when signal is back."); }
  }
  return (
    <Sheet open={open} onClose={onClose} title="How long did discharge take?">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p>Your total time today: exam, instructions, prescriptions, paperwork.</p>
        <div className="grid grid-cols-4 gap-2">{["20", "30", "35", "45"].map((m) => <Button key={m} look={min === m ? "ink" : "plain"} size="lg" aria-pressed={min === m} onClick={() => setMin(m)}>{m}</Button>)}</div>
        <label className="flex items-center gap-3 font-semibold">Minutes<input type="number" inputMode="numeric" min={1} max={300} required value={min} onChange={(e) => setMin(e.target.value)} className={inputClass} /></label>
        {n > 0 && <p className="text-lg font-bold">{n > 30 ? "99239, more than 30 minutes" : "99238, 30 minutes or less"}</p>}
        <p className="text-sm text-ink-2">This goes in your note as documented time. {p.patient.name} leaves your list once you send the charge.</p>
        <Button type="submit" look="go" size="lg" className="w-full" busy={busy} disabled={!(n > 0 && n <= 300)}>Add discharge</Button>
      </form>
    </Sheet>
  );
}
