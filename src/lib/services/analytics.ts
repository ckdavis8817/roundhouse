import { addDays, toDate, todayIn, toYmd } from "../dates";
import { db } from "../db";
import type { SessionUser } from "../session";

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export async function getAnalytics(u: SessionUser, days: number) {
  const today = todayIn(u.timezone), from = addDays(today, 1 - days);
  const [charges, queries, active] = await Promise.all([
    db.charge.findMany({ where: { practiceId: u.practiceId, status: { not: "DRAFT" }, dos: { gte: toDate(from), lte: toDate(today) } }, include: { lines: true, provider: true, suggestions: { where: { severity: "REVENUE" } } } }),
    db.billerQuery.findMany({ where: { charge: { practiceId: u.practiceId }, createdAt: { gte: toDate(from) } } }),
    db.encounter.findMany({ where: { practiceId: u.practiceId, admitDate: { lte: toDate(today) }, OR: [{ dischargedAt: null }, { dischargedAt: { gte: toDate(from) } }] }, include: { charges: { where: { status: { not: "DRAFT" }, dos: { gte: toDate(from), lt: toDate(today) } }, select: { dos: true } } } }),
  ]);
  const value = (c: (typeof charges)[number]) => c.lines.reduce((n, l) => n + l.feeCents * l.units, 0);
  const won = (c: (typeof charges)[number]) => c.suggestions.filter((s) => s.status === "ACCEPTED").reduce((n, s) => n + s.deltaCents, 0);
  const byDay = Array.from({ length: days }, (_, i) => { const d = addDays(from, i), on = charges.filter((c) => toYmd(c.dos) === d); const recovered = on.reduce((n, c) => n + won(c), 0); return { day: d, count: on.length, capturedCents: on.reduce((n, c) => n + value(c), 0), recoveredCents: recovered }; });
  const providers = [...new Map(charges.map((c) => [c.providerId, c.provider.name]))].map(([id, name]) => { const on = charges.filter((c) => c.providerId === id); return { name, count: on.length, capturedCents: on.reduce((n, c) => n + value(c), 0), recoveredCents: on.reduce((n, c) => n + won(c), 0) }; }).sort((a, b) => b.capturedCents - a.capturedCents);

  // Patient-days before today that never produced a charge.
  let patientDays = 0, unbilled = 0;
  for (const e of active) {
    const start = toYmd(e.admitDate) > from ? toYmd(e.admitDate) : from, end = e.dischargedAt ? todayIn(u.timezone, e.dischargedAt) : addDays(today, -1);
    const billed = new Set(e.charges.map((c) => toYmd(c.dos)));
    for (let d = start; d <= end && d < today; d = addDays(d, 1)) { patientDays++; if (!billed.has(d)) unbilled++; }
  }
  const offered = charges.flatMap((c) => c.suggestions), radar = charges.filter((c) => c.fromRadar);
  return {
    from, to: today, byDay, providers,
    capturedCents: charges.reduce((n, c) => n + value(c), 0), chargeCount: charges.length,
    recoveredCents: charges.reduce((n, c) => n + won(c), 0), upgradesTaken: offered.filter((s) => s.status === "ACCEPTED").length, upgradesOffered: offered.length,
    turnaroundMin: median(charges.filter((c) => c.submittedAt).map((c) => (c.submittedAt!.getTime() - c.startedAt.getTime()) / 60000)),
    answerMin: median(queries.filter((q) => q.answeredAt).map((q) => (q.answeredAt!.getTime() - q.createdAt.getTime()) / 60000)), queryCount: queries.length,
    radarSaves: radar.length, radarCents: radar.reduce((n, c) => n + value(c), 0), patientDays, unbilledDays: unbilled,
  };
}
export type Analytics = Awaited<ReturnType<typeof getAnalytics>>;
