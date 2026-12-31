"use client";
import { LogOut } from "lucide-react";
import { signOut, useIdleLock } from "@/client/idle";
import { Button, cn, Mark } from "@/components/ui";
import { brand } from "@/config/brand";
import type { Role } from "@/generated/prisma/enums";

const LINKS: [string, string, Role[]][] = [["/billing", "Superbills", ["BILLER", "ADMIN"]], ["/analytics", "Revenue", ["BILLER", "ADMIN", "GROUP_LEAD"]], ["/admin", "Security", ["ADMIN"]], ["/round", "Rounds", ["PROVIDER", "GROUP_LEAD"]]];

export function Frame({ me, here, children }: { me: { name: string; role: Role }; here: string; children: React.ReactNode }) {
  const left = useIdleLock();
  return (
    <div className="min-h-dvh">
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5 lg:px-6">
          <span className="flex items-center gap-2 text-lg font-bold"><Mark /> {brand.name}</span>
          <nav aria-label="Main" className="flex gap-1">{LINKS.filter((l) => l[2].includes(me.role)).map(([to, label]) => <a key={to} href={to} aria-current={here === to ? "page" : undefined} className={cn("flex min-h-10 items-center rounded-lg px-3 font-semibold text-white/80 hover:bg-white/10", here === to && "bg-white/15 text-white")}>{label}</a>)}</nav>
          <span className="ml-auto flex items-center gap-2"><span className="hidden sm:inline">{me.name}</span><button type="button" aria-label="Sign out" className="grid size-10 place-items-center rounded-lg hover:bg-white/10" onClick={() => void signOut()}><LogOut className="size-5" /></button></span>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-4 py-5 lg:px-6">{children}</main>
      {left !== null && <div role="alertdialog" aria-label="Still there?" className="fixed inset-0 z-50 grid place-items-center bg-ink/70 p-6"><div className="w-full max-w-sm rounded-2xl bg-card p-6 text-center"><p className="text-2xl font-bold">Locking in {left} seconds</p><p className="mt-2 text-ink-2">We sign you out after 15 minutes to protect patients.</p><Button look="go" size="lg" className="mt-5 w-full">I&apos;m here</Button></div></div>}
    </div>
  );
}
