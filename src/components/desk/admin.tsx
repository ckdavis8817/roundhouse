"use client";
import { ShieldAlert, ShieldCheck, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/client/api";
import { Badge, Button, Card, Field, inputClass, Notice, Segmented, Sheet } from "@/components/ui";

type Row = { seq: number; at: string; who: string; role: string | null; action: string; entity: string | null; entityId: string | null; detail: unknown; ip: string | null };
type User = { id: string; name: string; credential: string | null; email: string; role: string; group: string | null; active: boolean };
const ROLES: [string, string][] = [["PROVIDER", "Provider"], ["GROUP_LEAD", "Group lead"], ["BILLER", "Biller"], ["ADMIN", "Admin"]];
const show = (d: unknown) => (d && Object.keys(d).length ? JSON.stringify(d) : "");
const plain = (s: string) => { const t = s.toLowerCase().replaceAll("_", " "); return t[0].toUpperCase() + t.slice(1); };

export function Admin({ myId }: { myId: string }) {
  const [tab, setTab] = useState<"log" | "team">("log");
  return <div className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">{tab === "log" ? "Who touched what" : "Team"}</h1><Segmented label="View" value={tab} onChange={setTab} options={[{ value: "log", label: "Audit trail" }, { value: "team", label: "Team" }]} /></div>{tab === "log" ? <Trail /> : <Team myId={myId} />}</div>;
}

function Trail() {
  const [rows, setRows] = useState<Row[]>([]), [intact, setIntact] = useState<boolean | null>(null), [more, setMore] = useState(true), [err, setErr] = useState("");
  const load = useCallback((before?: number) => api<{ intact: boolean; rows: Row[] }>(`/api/admin/audit${before ? `?before=${before}` : ""}`).then((d) => { setIntact(d.intact); setMore(d.rows.length === 100); setRows((r) => (before ? [...r, ...d.rows] : d.rows)); }, (e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="space-y-4">
      {err && <Notice>{err}</Notice>}
      {intact !== null && (intact ? <p className="flex items-center gap-2 font-semibold text-go"><ShieldCheck className="size-5" /> Trail intact. Every entry is chained to the one before it.</p> : <Notice><ShieldAlert className="mr-2 inline size-5" />This trail has been altered. Treat it as a security incident.</Notice>)}
      <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full min-w-[900px] text-left text-sm"><thead><tr className="border-b text-ink-2">{["#", "When", "Who", "Role", "What", "Record", "Detail", "IP"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.seq} className="border-b align-top last:border-0"><td className="px-3 py-2 tabular-nums">{r.seq}</td><td className="whitespace-nowrap px-3 py-2">{new Date(r.at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "medium" })}</td><td className="px-3 py-2 font-semibold">{r.who}</td><td className="px-3 py-2">{r.role ? plain(r.role) : ""}</td><td className="px-3 py-2">{plain(r.action)}</td><td className="px-3 py-2">{r.entity}<span className="block max-w-40 truncate text-ink-2" title={r.entityId ?? ""}>{r.entityId}</span></td><td className="max-w-xs truncate px-3 py-2 text-ink-2" title={show(r.detail)}>{show(r.detail)}</td><td className="px-3 py-2 tabular-nums">{r.ip}</td></tr>)}</tbody></table></div>
      {more && rows.length > 0 && <Button onClick={() => void load(rows.at(-1)!.seq)}>Older entries</Button>}
    </div>
  );
}

function Team({ myId }: { myId: string }) {
  const [users, setUsers] = useState<User[]>([]), [adding, setAdding] = useState(false), [role, setRole] = useState("BILLER"), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const load = useCallback(() => api<User[]>("/api/admin/users").then(setUsers, (e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  const post = async (json: object) => { setBusy(true); setErr(""); try { await api("/api/admin/users", { json }); await load(); return true; } catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); } };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-ink-2">Biller seats are free. Add as many as you need.</p><Button look="go" onClick={() => { setErr(""); setAdding(true); }}><UserPlus /> Add someone</Button></div>
      {err && !adding && <Notice>{err}</Notice>}
      <Card className="p-0"><ul className="divide-y">{users.map((u) => <li key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3"><div className="min-w-0 flex-1"><p className="font-bold">{u.name}{u.credential && `, ${u.credential}`}</p><p className="text-sm text-ink-2">{u.email}{u.group && `. ${u.group}`}</p></div><Badge>{ROLES.find((r) => r[0] === u.role)?.[1]}</Badge>{!u.active && <Badge tone="stop">Off</Badge>}{u.id !== myId && <Button size="sm" look={u.active ? "stop" : "plain"} disabled={busy} onClick={() => void post({ action: "setActive", id: u.id, active: !u.active })}>{u.active ? "Turn off access" : "Turn on"}</Button>}</li>)}</ul></Card>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add someone">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), npi = String(f.get("npi") ?? ""); void post({ action: "create", name: f.get("name"), email: f.get("email"), password: f.get("password"), role, ...(npi && { npi }) }).then((ok) => ok && setAdding(false)); }}>
          <Field label="Name" name="name" required minLength={3} /><Field label="Work email" name="email" type="email" required />
          <label className="block"><span className="mb-1 block text-sm font-semibold">Role</span><select value={role} onChange={(e) => setRole(e.target.value)} className={inputClass}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {(role === "PROVIDER" || role === "GROUP_LEAD") && <Field label="NPI" name="npi" inputMode="numeric" pattern="\d{10}" required hint="10 digits. Needed to bill." />}
          <Field label="First password" name="password" type="password" autoComplete="new-password" minLength={12} required hint="12 or more characters. Share it in person or by phone." />
          {err && <Notice>{err}</Notice>}
          <Button type="submit" look="go" size="lg" className="w-full" busy={busy}>Add to the team</Button>
        </form>
      </Sheet>
    </div>
  );
}
