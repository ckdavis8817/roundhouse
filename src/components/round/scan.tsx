"use client";
import { Camera, Check, ImageUp, Loader2, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/client/api";
import { Badge, Button, Card, Field, inputClass, Notice, Segmented } from "@/components/ui";
import type { AssetDto } from "@/lib/services/census";
import type { Go } from "./app";
import { useStore } from "./store";

type Kind = "STICKER" | "WRISTBAND" | "FACE_SHEET";

/** Shrink on the phone, so a burst sends fast on hospital wifi. */
async function toJpeg(src: Blob | HTMLVideoElement): Promise<Blob> {
  const img = src instanceof Blob ? await createImageBitmap(src, { imageOrientation: "from-image" }) : src;
  const w = img instanceof HTMLVideoElement ? img.videoWidth : img.width, h = img instanceof HTMLVideoElement ? img.videoHeight : img.height;
  const k = Math.min(1, 1800 / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/jpeg", 0.88));
}

export function Scan({ go }: { go: Go }) {
  const { census, send, say } = useStore();
  const [kind, setKind] = useState<Kind>("STICKER"), [facility, setFacility] = useState(""), [live, setLive] = useState(false), [shots, setShots] = useState(0), [pages, setPages] = useState<Blob[]>([]), [flash, setFlash] = useState(false);
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream>(null), picker = useRef<HTMLInputElement>(null);
  const fac = facility || census?.facilities[0]?.id || "";

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setLive(false); };
  useEffect(() => stop, []);
  async function start() {
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      setLive(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = stream.current; void video.current.play(); } });
    } catch { picker.current?.click(); }
  }

  /** Fire and forget. The shutter never waits for reading, or for signal. */
  function save(blobs: Blob[]) {
    const form = new FormData(), key = crypto.randomUUID();
    form.set("clientKey", key); form.set("kind", kind);
    if (fac) form.set("facilityId", fac);
    blobs.forEach((b, i) => form.append("page", b, `${i}.jpg`));
    setShots((n) => n + 1);
    void send("/api/capture", form, "photo", key).catch(() => say("This phone is out of storage. Free some space and try again."));
  }
  async function take(blob: Blob) { if (kind === "FACE_SHEET") setPages((p) => (p.length < 8 ? [...p, blob] : p)); else save([blob]); }
  async function shutter() {
    if (!video.current?.videoWidth) return;
    setFlash(true); setTimeout(() => setFlash(false), 90);
    navigator.vibrate?.(20);
    await take(await toJpeg(video.current));
  }
  async function pick(files: FileList | null) {
    for (const f of files ?? []) { try { await take(await toJpeg(f)); } catch { say(`${f.name} isn't a photo we can read`); } }
    if (picker.current) picker.current.value = "";
  }

  const assets = census?.assets ?? [], reading = assets.filter((a) => a.status === "PENDING" || a.status === "PROCESSING"), stuck = assets.filter((a) => a.status === "NEEDS_REVIEW" || a.status === "FAILED"), done = assets.filter((a) => a.status === "DONE").reverse();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Scan labels</h1>
      <Segmented label="What are you scanning" value={kind} onChange={(k) => { setKind(k); setPages([]); }} options={[{ value: "STICKER", label: "Sticker" }, { value: "WRISTBAND", label: "Wristband" }, { value: "FACE_SHEET", label: "Face sheet" }]} />
      {!!census && census.facilities.length > 1 && <label className="flex items-center gap-3"><span className="shrink-0 font-semibold">Rounding at</span><select className={inputClass} value={fac} onChange={(e) => setFacility(e.target.value)}>{census.facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}

      <div className="relative overflow-hidden rounded-xl bg-ink text-white">
        {live ? <video ref={video} playsInline muted className="aspect-[4/3] w-full object-cover" /> : (
          <div className="grid aspect-[16/10] place-items-center p-6 text-center"><p className="max-w-[24ch] text-lg font-semibold">{kind === "FACE_SHEET" ? "Shoot every page, then save them as one." : "Shoot them all in a row. We read them while you walk."}</p></div>
        )}
        {flash && <div className="absolute inset-0 bg-white/80" />}
        {shots > 0 && <span className="absolute right-3 top-3 rounded-lg bg-leak px-3 py-1 text-lg font-bold tabular-nums text-ink">{shots} taken</span>}
      </div>
      <input ref={picker} type="file" accept="image/*" multiple hidden data-testid="picker" onChange={(e) => void pick(e.target.files)} />
      <div className="flex gap-3">
        {live ? <><Button look="go" size="lg" className="flex-1" onClick={() => void shutter()}><Camera /> Take photo</Button><Button size="lg" onClick={stop}>Done</Button></>
          : <><Button look="go" size="lg" className="flex-1" onClick={() => void start()}><Camera /> Open camera</Button><Button size="lg" onClick={() => picker.current?.click()}><ImageUp /> Photos</Button></>}
      </div>
      {pages.length > 0 && <Button look="ink" size="lg" className="w-full" onClick={() => { save(pages); setPages([]); }}>Save face sheet, {pages.length} page{pages.length > 1 ? "s" : ""}</Button>}

      {stuck.map((a) => <Review key={a.id} a={a} />)}
      {(reading.length > 0 || done.length > 0) && (
        <section aria-label="Scanned in the last day"><h2 className="mb-2 text-lg font-bold">{reading.length ? `Reading ${reading.length}` : "On your list"}</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {reading.map((a) => <li key={a.id} className="flex min-h-12 items-center gap-3 px-4 text-ink-2"><Loader2 className="size-5 animate-spin" aria-hidden /> Reading label</li>)}
            {done.map((a) => <li key={a.id}><button type="button" className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-paper" onClick={() => go(`p/${a.encounterId}`)}><Check className="size-5 shrink-0 text-go" aria-hidden /><span className="flex-1"><span className="block font-semibold">{a.fields?.lastName}, {a.fields?.firstName}</span><span className="text-sm text-ink-2">{a.note ?? "New patient added"}</span></span><span className="font-semibold tabular-nums">{a.fields?.room}</span></button></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}

function Review({ a }: { a: AssetDto }) {
  const { census, refresh, say } = useStore(), f = a.fields;
  const [v, set] = useState({ firstName: f?.firstName ?? "", lastName: f?.lastName ?? "", dob: f?.dob ?? "", mrn: f?.mrn ?? "", room: f?.room ?? "" }), [fac, setFac] = useState(a.facilityId ?? ""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function post(json: object) {
    setBusy(true); setErr("");
    try { const r = await api<{ status?: string; issue?: string }>(`/api/capture/${a.id}`, { json }); if (r.status === "NEEDS_REVIEW") setErr(r.issue ?? ""); else say("Sorted"); await refresh(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const save = (same?: boolean) => post({ action: "save", fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim() || null])), facilityId: fac || null, same });
  const input = (k: keyof typeof v, label: string, type = "text") => <Field label={label} type={type} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />;
  return (
    <Card className="space-y-3 border-2 border-leak" data-testid="review">
      <div className="flex items-start justify-between gap-3"><p className="flex items-start gap-2 text-lg font-bold"><TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />{a.issue}</p><Badge tone="leak">Needs you</Badge></div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/assets/${a.id}/pages/0`} alt="The label you photographed" className="w-full rounded-lg border" />
      {a.candidateId ? <div className="flex gap-3"><Button look="go" className="flex-1" busy={busy} onClick={() => void save(true)}>Same person</Button><Button className="flex-1" disabled={busy} onClick={() => void save(false)}>Someone new</Button></div> : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="grid grid-cols-2 gap-3">{input("lastName", "Last name")}{input("firstName", "First name")}{input("dob", "Birth date", "date")}{input("mrn", "MRN")}{input("room", "Room")}
            <label><span className="mb-1 block text-sm font-semibold">Hospital</span><select className={inputClass} value={fac} onChange={(e) => setFac(e.target.value)}><option value="">Choose</option>{census?.facilities.map((x) => <option key={x.id} value={x.id}>{x.shortName}</option>)}</select></label></div>
          <Button type="submit" look="go" className="w-full" busy={busy}>Add to my list</Button>
        </form>
      )}
      {err && <Notice>{err}</Notice>}
      <div className="flex gap-3">{a.status === "FAILED" && <Button size="sm" disabled={busy} onClick={() => void post({ action: "retry" })}><RotateCcw /> Read it again</Button>}<Button size="sm" look="ghost" disabled={busy} onClick={() => void post({ action: "discard" })}><Trash2 /> Discard photo</Button></div>
    </Card>
  );
}
