"use client";
import { useEffect, useState } from "react";
import { api, money, usDate } from "@/client/api";
import { Card, Notice, Segmented } from "@/components/ui";
import type { Analytics } from "@/lib/services/analytics";

// Chart steps of the brand green and orange, checked for contrast and colour blindness on white.
const FIRST = "#008f6b", WON = "#e85a0c";
const mins = (m: number | null) => (m === null ? "–" : m < 1 ? "under a minute" : m < 60 ? `${Math.round(m)} min` : m < 2880 ? `${(m / 60).toFixed(1)} hr` : `${(m / 1440).toFixed(1)} days`);

export function Revenue() {
  const [days, setDays] = useState<"14" | "30">("14"), [d, setD] = useState<Analytics | null>(null), [err, setErr] = useState("");
  useEffect(() => { let on = true; api<Analytics>(`/api/analytics?days=${days}`).then((x) => { if (on) { setD(x); setErr(""); } }, (e) => on && setErr(e.message)); return () => { on = false; }; }, [days]);
  if (!d) return err ? <Notice>{err}</Notice> : <p className="py-16 text-center text-lg text-ink-2">Adding it up</p>;
  const coverage = d.patientDays ? Math.round(((d.patientDays - d.unbilledDays) / d.patientDays) * 100) : null;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3"><h1 className="text-3xl font-extrabold">{money(d.recoveredCents)} you would have left behind</h1><Segmented label="Time range" value={days} onChange={setDays} options={[{ value: "14", label: "14 days" }, { value: "30", label: "30 days" }]} /></div>
      {err && <Notice>{err}</Notice>}
      <dl className="grid gap-px overflow-hidden rounded-xl border bg-line sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Charges captured" value={money(d.capturedCents)} sub={`${d.chargeCount} charges`} />
        <Stat label="Recovered by better coding" value={money(d.recoveredCents)} sub={`${d.upgradesTaken} of ${d.upgradesOffered} upgrades accepted`} />
        <Stat label="Bedside to biller" value={mins(d.turnaroundMin)} sub={`Median. Questions answered in ${mins(d.answerMin)}`} />
        <Stat label="Patient days billed" value={coverage === null ? "–" : `${coverage}%`} sub={`${d.unbilledDays} missed. Radar caught ${d.radarSaves}, worth ${money(d.radarCents)}`} />
      </dl>
      <Card className="space-y-4"><h2 className="text-lg font-bold">Captured each day</h2><Bars rows={d.byDay} /></Card>
      <Card className="space-y-3 overflow-x-auto"><h2 className="text-lg font-bold">By provider</h2>
        <table className="w-full min-w-[480px] text-left tabular-nums"><thead><tr className="border-b text-sm text-ink-2"><th className="py-2 font-semibold">Provider</th><th className="py-2 text-right font-semibold">Charges</th><th className="py-2 text-right font-semibold">Captured</th><th className="py-2 text-right font-semibold">Recovered</th></tr></thead>
          <tbody>{d.providers.map((p) => <tr key={p.name} className="border-b last:border-0"><td className="py-2.5 font-semibold">{p.name}</td><td className="text-right">{p.count}</td><td className="text-right">{money(p.capturedCents)}</td><td className="text-right">{money(p.recoveredCents)}</td></tr>)}</tbody></table>
      </Card>
      <p className="max-w-3xl text-ink-2">Dollars are estimates from your practice fee table, not payments received. Recovered counts only code changes a doctor reviewed and accepted.</p>
    </div>
  );
}
const Stat = ({ label, value, sub }: { label: string; value: string; sub: string }) => <div className="bg-card p-4"><dt className="font-semibold">{label}</dt><dd className="mt-1 text-3xl font-extrabold">{value}</dd><dd className="mt-1 text-sm text-ink-2">{sub}</dd></div>;

const short = (d: string) => usDate(d).split("/").slice(0, 2).join("/");
function Bars({ rows }: { rows: Analytics["byDay"] }) {
  const [at, setAt] = useState<number | null>(null);
  const W = 1000, H = 260, L = 64, B = 28, T = 10, plot = H - B - T, slot = (W - L) / rows.length, bw = Math.min(24, slot * 0.62);
  const max = Math.max(...rows.map((r) => r.capturedCents), 1), raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw)!, top = step * Math.ceil(max / step);
  const y = (c: number) => T + plot - (c / top) * plot, every = Math.ceil(rows.length / 10), hot = at === null ? null : rows[at];
  const cap = (x: number, y0: number, h: number, w: number) => { const r = Math.min(4, h); return `M${x},${y0 + h}V${y0 + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y0 + h}Z`; };
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm"><span className="flex items-center gap-2"><i className="size-3 rounded-sm" style={{ background: FIRST }} />As first coded</span><span className="flex items-center gap-2"><i className="size-3 rounded-sm" style={{ background: WON }} />Recovered by accepted upgrades</span></div>
      <div className="overflow-x-auto"><div className="relative min-w-[640px]">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Estimated dollars captured per day. The table below has every value." className="w-full" onPointerLeave={() => setAt(null)}>
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--color-line)" /><text x={L - 10} y={y(v) + 4} textAnchor="end" fontSize="13" fill="var(--color-ink-2)">{money(v)}</text></g>)}
          {rows.map((r, i) => {
            const x = L + slot * i + (slot - bw) / 2, base = r.capturedCents - r.recoveredCents, won = Math.max(0, r.recoveredCents), hw = (won / top) * plot, hb = (base / top) * plot - (won ? 2 : 0);
            return <g key={r.day} opacity={at === null || at === i ? 1 : 0.55}>
              {hb > 0 && (won ? <rect x={x} y={y(base) + 2} width={bw} height={hb} fill={FIRST} /> : <path d={cap(x, y(base), hb, bw)} fill={FIRST} />)}
              {won > 0 && <path d={cap(x, y(r.capturedCents), hw, bw)} fill={WON} />}
              {i % every === 0 && <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="13" fill="var(--color-ink-2)">{short(r.day)}</text>}
              <rect x={L + slot * i} y={T} width={slot} height={plot + B} fill="transparent" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />
            </g>;
          })}
        </svg>
        {hot && <div className="pointer-events-none absolute top-0 z-10 w-44 -translate-x-1/2 rounded-lg bg-ink px-3 py-2 text-sm text-white" style={{ left: `${Math.min(90, Math.max(12, ((L + slot * (at! + 0.5)) / W) * 100))}%` }}><p className="font-bold">{usDate(hot.day)}</p><p>{money(hot.capturedCents)} captured</p><p>{money(hot.recoveredCents)} recovered</p><p>{hot.count} charge{hot.count === 1 ? "" : "s"}</p></div>}
      </div></div>
      <details className="mt-3"><summary className="font-semibold underline underline-offset-4">Show as a table</summary>
        <table className="mt-2 w-full max-w-xl text-left tabular-nums"><thead><tr className="border-b text-sm text-ink-2"><th className="py-1.5">Day</th><th className="text-right">Charges</th><th className="text-right">Captured</th><th className="text-right">Recovered</th></tr></thead><tbody>{rows.map((r) => <tr key={r.day} className="border-b last:border-0"><td className="py-1.5">{usDate(r.day)}</td><td className="text-right">{r.count}</td><td className="text-right">{money(r.capturedCents)}</td><td className="text-right">{money(r.recoveredCents)}</td></tr>)}</tbody></table></details>
    </div>
  );
}
