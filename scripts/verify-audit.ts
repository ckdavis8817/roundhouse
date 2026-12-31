import "dotenv/config";
import { db } from "../src/lib/db";

const [bad] = await db.$queryRaw<{ broken_seq: bigint }[]>`SELECT * FROM audit_verify()`;
const total = await db.auditLog.count();
await db.$disconnect();
if (bad) { console.error(`Audit chain is broken at entry ${bad.broken_seq}`); process.exit(1); }
console.log(`Audit chain intact: ${total} entries`);
