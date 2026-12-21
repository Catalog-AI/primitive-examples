import { parentPort } from "node:worker_threads";
import Redis from "ioredis";
import { setTimeout as wait } from "node:timers/promises";
const r = new Redis({ host: "127.0.0.1", port: 6379, maxRetriesPerRequest: 2 });
await r.ping();
const start = performance.now(),
  samples = [];
let done = false;
parentPort.once("message", () => {
  done = true;
});
parentPort.postMessage("ready");
while (!done) {
  const [[a, active], [b, ttl]] = await r
    .multi()
    .llen("bull:plans:active")
    .pttl("bull:plans:snapshot:lock")
    .exec();
  if (a || b) throw Error("failed to inspect local queue");
  samples.push([Math.round(performance.now() - start), active, ttl]);
  await wait(250);
}
await r.quit();
parentPort.postMessage(samples);
