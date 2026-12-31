import "dotenv/config";
import { Worker } from "bullmq";
import { QUEUE, redisConnection, runJob, type Job } from "./lib/jobs";

if (!process.env.REDIS_URL) throw new Error("Set REDIS_URL to run the worker");
const w = new Worker<Job>(QUEUE, (j) => runJob(j.data), { connection: redisConnection(), concurrency: 4 });
w.on("ready", () => console.log("worker ready"));
w.on("failed", (j, e) => console.error("job failed", j?.data.type, j?.data.id, e.name));
process.on("SIGTERM", async () => { await w.close(); process.exit(0); });
