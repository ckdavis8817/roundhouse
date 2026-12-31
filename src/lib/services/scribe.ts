import { engine } from "../ai";
import { log } from "../audit-log";
import { dictionary } from "../codes";
import { groundFacts } from "../coding/facts";
import type { Visit } from "../coding/mdm";
import { propose } from "../coding/propose";
import { daysBetween, toYmd } from "../dates";
import { db } from "../db";
import { lockCharge, refreshAudit } from "./charge";

export async function processDictation(chargeId: string) {
  const claimed = await db.charge.updateMany({
    where: { id: chargeId, OR: [{ scribeStatus: { in: ["PENDING", "FAILED"] } }, { scribeStatus: "PROCESSING", updatedAt: { lt: new Date(Date.now() - 120_000) } }] },
    data: { scribeStatus: "PROCESSING", scribeError: null },
  });
  if (!claimed.count) return;
  const c = await db.charge.findUniqueOrThrow({ where: { id: chargeId }, include: { encounter: true } });
  try {
    const said = c.transcript ?? "", dos = toYmd(c.dos), admit = toYmd(c.encounter.admitDate);
    const [ai, dict] = await Promise.all([engine(), dictionary()]);
    const raw = await ai.readDictation(said, { hospitalDay: daysBetween(admit, dos) + 1, codes: [...dict.values()].map((d) => `${d.code} ${d.label}`).join("\n") });
    const { facts, dropped } = groundFacts(raw, said);
    const visit: Visit = facts.dischargeToday || c.visitType === "DISCHARGE" || c.visitType === "SAMEDAY" ? (admit === dos ? "SAMEDAY" : "DISCHARGE") : c.visitType;
    const proposal = propose(facts, visit, (code) => dict.get(code), dropped);
    await db.$transaction(async (tx) => {
      const now = await lockCharge(tx, { id: c.id, practiceId: c.practiceId });
      // Newer words arrived, or the charge went out, while we were reading. Leave it to the newer job.
      if (now.transcript !== c.transcript || !["DRAFT", "FLAGGED_QUERY"].includes(now.status)) return;
      const have = new Set(now.lines.map((l) => l.code));
      const fresh = proposal.codes.some((p) => !have.has(p.code));
      await tx.charge.update({
        where: { id: c.id },
        data: {
          facts, scribeStatus: "DONE", aiEngine: ai.name, evolvedAt: new Date(), ...(fresh && { proposal }),
          // A note the doctor has edited by hand is theirs. Don't overwrite it.
          ...(!(now.soap as { edited?: boolean } | null)?.edited && { soap: facts.soap }),
        },
      });
      if (!fresh) await tx.$executeRaw`UPDATE "Charge" SET proposal = NULL WHERE id = ${c.id}`;
      await refreshAudit(tx, c.id);
      await log(tx, { id: c.providerId, practiceId: c.practiceId }, "DICTATION_READ", "Charge", c.id, { engine: ai.name, dropped, codes: proposal.codes.map((x) => x.code) });
    }, { timeout: 15_000 });
  } catch (e) {
    await db.charge.updateMany({ where: { id: chargeId, scribeStatus: "PROCESSING" }, data: { scribeStatus: "FAILED", scribeError: "Couldn't read that dictation. Your words are saved. Try again." } });
    throw e;
  }
}
