"use client";
import { useEffect, useState } from "react";
import { api } from "@/client/api";
import { expireIfIdle } from "@/client/queue";
import { Button, Field, Mark, Notice } from "@/components/ui";
import { brand } from "@/config/brand";

const DEMO = [["okafor", "Maya Okafor, MD", "Hospitalist, 6 patients"], ["reyes", "Daniel Reyes, MD", "Cardiology, group lead"], ["nair", "Priya Nair, NP", "Hospitalist"], ["billing", "Tess Lindqvist", "Biller"], ["admin", "Sam Abara", "Admin"]] as const;

export function LoginForm({ demo }: { demo: boolean }) {
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState("");
  useEffect(() => { void expireIfIdle().catch(() => {}); }, []);
  async function go(e: string, p: string, who: string) {
    setBusy(who); setError("");
    try { await api("/api/auth/login", { json: { email: e, password: p } }); location.replace("/"); } catch (x) { setError((x as Error).message); setBusy(""); }
  }
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="flex flex-col justify-between gap-10 bg-ink px-6 py-8 text-white lg:p-14">
        <p className="flex items-center gap-2 text-xl font-bold"><Mark /> {brand.name}</p>
        <div><h1 className="max-w-[12ch] text-5xl font-extrabold leading-[1.02] lg:text-7xl">{brand.tagline}</h1><p className="mt-5 max-w-md text-lg text-white/80">Snap the sticker. Say what you did. Send the charge before you reach the elevator.</p></div>
        <p className="hidden text-white/70 lg:block">Codes come from what you documented. We flag too high as fast as too low.</p>
      </div>
      <div className="flex flex-col justify-center gap-8 px-6 py-8 lg:px-14">
        <form className="w-full max-w-sm space-y-4" onSubmit={(e) => { e.preventDefault(); void go(email, password, "form"); }}>
          <h2 className="text-2xl font-bold">Sign in</h2>
          <Field label="Work email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <Notice>{error}</Notice>}
          <Button type="submit" look="go" size="lg" className="w-full" busy={busy === "form"}>Sign in</Button>
        </form>
        {demo && (
          <div className="w-full max-w-sm">
            <h3 className="font-bold">Demo accounts</h3><p className="mb-3 text-ink-2">Every patient here is made up.</p>
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {DEMO.map(([id, name, what]) => <li key={id}><button type="button" disabled={!!busy} onClick={() => void go(`${id}@harborline.test`, "rounds-demo-2026", id)} className="flex min-h-14 w-full items-baseline justify-between gap-3 px-4 py-3 text-left hover:bg-paper"><span className="font-semibold">{name}</span><span className="text-sm text-ink-2">{busy === id ? "Signing in" : what}</span></button></li>)}
            </ul>
          </div>
        )}
      </div>
    </main>
  );
}
