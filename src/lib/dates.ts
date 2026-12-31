/** Dates of service are calendar days in the practice's timezone, passed around as "YYYY-MM-DD". */
export const todayIn = (tz: string, at = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
export const toDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
export const toYmd = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (ymd: string, n: number) => toYmd(new Date(toDate(ymd).getTime() + n * 86400000));
export const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000);
