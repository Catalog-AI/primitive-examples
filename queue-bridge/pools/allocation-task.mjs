import { randomUUID } from "node:crypto";
import { threadId } from "node:worker_threads";
import { allocate } from "./jobs/allocation.mjs";

// Count fresh module instances independently of OS thread and process IDs.
const instance = randomUUID();
export default function calculate({ data }) {
  const start = Number(process.hrtime.bigint()) / 1e6;
  const before = process.threadCpuUsage();
  const output = allocate(data);
  const cpu = process.threadCpuUsage(before);
  return {
    pid: process.pid, threadId, instance, start, output,
    computeMs: Number(process.hrtime.bigint()) / 1e6 - start,
    threadCpuMs: (cpu.user + cpu.system) / 1000,
  };
}
