"use client";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Loader2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useId } from "react";
import { twMerge } from "tailwind-merge";

/** shadcn-style primitives: Radix behaviour, cva variants, our tokens. */
export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

const button = cva("inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors select-none disabled:opacity-45 disabled:cursor-not-allowed [&_svg]:shrink-0", {
  variants: {
    look: {
      go: "bg-go text-white hover:bg-[#00543f] active:bg-[#004634]", ink: "bg-ink text-white hover:bg-[#23382f]", leak: "bg-leak text-ink hover:bg-[#f55d0c]",
      plain: "bg-card border hover:bg-paper", ghost: "hover:bg-ink/5", stop: "border border-stop/40 bg-card text-stop hover:bg-stop-soft",
    },
    size: { lg: "min-h-14 px-5 text-lg [&_svg]:size-6", md: "min-h-11 px-4 text-base [&_svg]:size-5", sm: "whitespace-nowrap min-h-9 px-3 text-sm [&_svg]:size-4", icon: "size-11 [&_svg]:size-5" },
  },
  defaultVariants: { look: "plain", size: "md" },
});
export function Button({ look, size, busy, className, children, ...p }: React.ComponentProps<"button"> & VariantProps<typeof button> & { busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} className={cn(button({ look, size }), className)}>{busy && <Loader2 className="animate-spin" aria-hidden />}{children}</button>;
}

export const Card = ({ className, ...p }: React.ComponentProps<"section">) => <section {...p} className={cn("rounded-xl border bg-card p-4", className)} />;

const badge = cva("inline-flex items-center gap-1 rounded px-2 py-0.5 text-sm font-semibold whitespace-nowrap [&_svg]:size-3.5", {
  variants: { tone: { plain: "bg-ink/8 text-ink", go: "bg-go-soft text-go", leak: "bg-leak-soft text-ink", stop: "bg-stop-soft text-stop", ink: "bg-ink text-white" } }, defaultVariants: { tone: "plain" },
});
export const Badge = ({ tone, className, ...p }: React.ComponentProps<"span"> & VariantProps<typeof badge>) => <span {...p} className={cn(badge({ tone }), className)} />;

export const inputClass = "w-full rounded-lg border border-ink/30 bg-card px-3 min-h-11 placeholder:text-ink-2/80";
export function Field({ label, hint, className, ...p }: React.ComponentProps<"input"> & { label: string; hint?: string }) {
  const id = useId();
  return <div className={className}><label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label><input id={id} {...p} className={inputClass} />{hint && <p className="mt-1 text-sm text-ink-2">{hint}</p>}</div>;
}

export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/50" />
        <Dialog.Content aria-describedby={undefined} className={cn("fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] flex-col rounded-t-2xl bg-card pb-[env(safe-area-inset-bottom)] sm:bottom-auto sm:top-[8dvh] sm:rounded-2xl", wide ? "max-w-3xl" : "max-w-lg")}>
          <header className="flex items-center justify-between gap-3 border-b py-2 pl-4 pr-2"><Dialog.Title className="text-xl font-bold">{title}</Dialog.Title><Dialog.Close asChild><Button look="ghost" size="icon" aria-label="Close"><X /></Button></Dialog.Close></header>
          <div className="overflow-y-auto p-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-ink/8 p-1">
      {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn("min-h-10 flex-1 whitespace-nowrap rounded-md px-2 text-sm font-semibold text-ink-2 sm:px-4", value === o.value && "bg-card text-ink shadow-sm")}>{o.label}</button>)}
    </div>
  );
}

export const Notice = ({ tone = "stop", children }: { tone?: "stop" | "leak" | "go"; children: React.ReactNode }) => <p role={tone === "stop" ? "alert" : "status"} className={cn("rounded-lg px-3 py-2 font-medium", { stop: "bg-stop-soft text-stop", leak: "bg-leak-soft", go: "bg-go-soft text-go" }[tone])}>{children}</p>;

export const Mark = ({ className }: { className?: string }) => <svg viewBox="0 0 100 100" className={cn("size-7", className)} aria-hidden><path d="M50 14a36 36 0 1 0 36 36" fill="none" stroke="currentColor" strokeWidth="15" /><path d="M60 10a32 32 0 0 1 30 30H60z" fill="var(--color-leak)" /></svg>;
