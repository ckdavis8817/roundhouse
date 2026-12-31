import type { Queue } from "bullmq";
import { processAsset } from "./services/capture";
import { processDictation } from "./services/scribe";

/** Jobs carry row IDs only. PHI never goes into Redis. */
export type Job = { type: "asset" | "dictation"; id: string };
export const QUEUE = "roundhouse";
export const runJob = (j: Job) => (j.type === "asset" ? processAsset(j.id) : processDictation(j.id));

const g = globalThis as unknown as { rhQueue?: Queue; rhWaiting?: Job[]; rhRunning?: number };

export const redisConnection = () => {
  const u = new URL(process.env.REDIS_URL!);
  return { host: u.hostname, port: Number(u.port || 6379), username: u.username || undefined, password: decodeURIComponent(u.password) || undefined, tls: u.protocol === "rediss:" ? {} : undefined, maxRetriesPerRequest: null };
};

export async function enqueue(job: Job) {
  if (process.env.REDIS_URL) {
    g.rhQueue ??= new (await import("bullmq")).Queue(QUEUE, { connection: redisConnection() });
    await g.rhQueue.add(job.type, job, { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: true, removeOnFail: 500 });
    return;
  }
  (g.rhWaiting ??= []).push(job);
  drain();
}

/** No Redis: run inside the web process, two at a time. */
function drain() {
  while ((g.rhRunning ?? 0) < 2 && g.rhWaiting?.length) {
    const job = g.rhWaiting.shift()!;
    g.rhRunning = (g.rhRunning ?? 0) + 1;
    setImmediate(() => runJob(job).catch((e) => console.error("job failed", job.type, job.id, e instanceof Error ? e.name : "")).finally(() => { g.rhRunning!--; drain(); }));
  }
}
