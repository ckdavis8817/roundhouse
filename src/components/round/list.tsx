"use client";
import { Camera, Check, PenLine } from "lucide-react";
import { useState } from "react";
import { age, money } from "@/client/api";
import { Badge, Button, cn, Segmented } from "@/components/ui";
import type { CensusPatient } from "@/lib/services/census";
import type { Go } from "./app";
import { useStore } from "./store";

type Filter = "mine" | "group" | "unbilled";

export function PatientList({ go }: { go: Go }) {
  const { census } = useStore();
  const [filter, setFilter] = useState<Filter>("mine");
  const c = census!, mine = c.patients.filter((p) => p.attending.id === c.me.id), leaks = mine.filter((p) => !p.billedToday);
  const show = filter === "group" ? c.patients : filter === "unbilled" ? leaks : mine;
  const drafts = leaks.filter((p) => p.charge?.lines.length).length, sent = c.sentToday.reduce((n, s) => n + s.totalCents, 0);
  const gaps = mine.filter((p) => p.missedYesterday).length;

  return (
    <div className="space-y-5">
      {/* Missing Charge Radar: the last thing to look at before leaving the building. */}
      {mine.length > 0 && (leaks.length ? (
        <button type="button" data-testid="radar" onClick={() => setFilter("unbilled")} className="-mx-4 -mt-4 block w-[calc(100%+2rem)] bg-leak px-4 py-5 text-left text-ink">
          <span className="flex items-end gap-4">
            <span className="text-7xl font-extrabold leading-[0.8] tabular-nums">{leaks.length}</span>
            <span><span className="block text-xl font-bold leading-tight">{leaks.length === 1 ? "patient has" : "patients have"} no charge today</span><span className="block font-medium">{drafts ? `${drafts} started but not sent. ` : ""}Don&apos;t leave the building yet.</span></span>
          </span>
        </button>
      ) : (
        <div data-testid="radar" className="-mx-4 -mt-4 bg-go px-4 py-5 text-white"><p className="text-2xl font-bold">Every patient is billed. Go home.</p><p className="font-medium text-white/85">{money(sent)} sent today, estimated.</p></div>
      ))}

      <Segmented label="Which patients" value={filter} onChange={setFilter} options={[{ value: "mine", label: `Mine ${mine.length}` }, { value: "group", label: `Group ${c.patients.length}` }, { value: "unbilled", label: `Unbilled ${leaks.length}` }]} />
      {gaps > 0 && filter !== "group" && <p className="font-medium">{gaps} {gaps === 1 ? "patient" : "patients"} had no charge yesterday. Ask billing about a late entry.</p>}

      {c.facilities.map((f) => {
        const list = show.filter((p) => p.facilityId === f.id);
        return list.length > 0 && (
          <section key={f.id} aria-label={f.name}>
            <h2 className="mb-2 text-lg font-bold">{f.name}</h2>
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">{list.map((p) => <Row key={p.id} p={p} me={c.me.id} onOpen={() => { sessionStorage.setItem("rh-radar", filter === "unbilled" ? "1" : ""); go(`p/${p.id}`); }} />)}</ul>
          </section>
        );
      })}

      {!show.length && (
        <div className="space-y-4 rounded-xl border bg-card p-8 text-center">
          <p className="text-xl font-bold">{filter === "unbilled" ? "Nothing left to bill" : "No patients yet"}</p>
          {filter !== "unbilled" && <><p className="text-ink-2">Photograph your patient labels and your list builds itself.</p><Button look="go" size="lg" onClick={() => go("scan")}><Camera /> Scan labels</Button></>}
        </div>
      )}

      {c.sentToday.length > 0 && filter === "mine" && (
        <section><h2 className="mb-2 text-lg font-bold">Sent today <span className="font-medium text-ink-2">{money(sent)} est.</span></h2>
          <ul className="divide-y rounded-xl border bg-card">{c.sentToday.map((s) => <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3"><span className="font-semibold">{s.patient}</span><span className="tabular-nums text-ink-2">{s.codes.join(", ")}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function Row({ p, me, onOpen }: { p: CensusPatient; me: string; onOpen: () => void }) {
  const about = p.problems.length ? p.problems.slice(0, 2).map((x) => x.label).join(". ") : p.hospitalDay === 1 ? "New today" : "No problems listed yet";
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper">
        <span className="w-16 shrink-0"><span className="block text-lg font-bold leading-tight tabular-nums">{p.room ?? "No room"}</span><span className="text-sm text-ink-2">Day {p.hospitalDay}</span></span>
        <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{p.patient.name} <span className="font-normal text-ink-2">{age(p.patient.dob)}{p.patient.gender ?? ""}</span></span><span className="line-clamp-1 text-sm text-ink-2">{p.attending.id !== me ? `With ${p.attending.name}. ` : ""}{about}</span></span>
        <Status p={p} />
      </button>
    </li>
  );
}

export function Status({ p, className }: { p: CensusPatient; className?: string }) {
  if (p.charge?.status === "FLAGGED_QUERY") return <Badge tone="leak" className={className}>Question</Badge>;
  if (p.billedToday) return <Badge tone="go" className={className}><Check aria-hidden /> Sent</Badge>;
  if (p.charge?.lines.length || p.charge?.transcript) return <Badge tone="leak" className={className}><PenLine aria-hidden /> Draft</Badge>;
  return <Badge tone="leak" className={cn("border border-leak", className)}>No charge</Badge>;
}
