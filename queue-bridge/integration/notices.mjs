// Run in a separate thread so a synchronous processor cannot delay the sender.
import { workerData, parentPort } from "node:worker_threads";
import { Queue } from "bullmq";
const queue = new Queue(workerData.queue, {
  connection: workerData.connection,
});
await queue.waitUntilReady();
let timer,
  sent = 0,
  failure;
const pending = new Set();
function send() {
  const job = queue
    .add(
      "notice",
      { at: Date.now() },
      {
        ...(workerData.prioritize ? { priority: 1 } : {}),
        removeOnComplete: true,
        removeOnFail: true,
      },
    )
    .then(
      () => sent++,
      (error) => {
        failure = error;
      },
    )
    .finally(() => pending.delete(job));
  pending.add(job);
}
parentPort.on("message", async (message) => {
  if (message === "start") {
    timer = setInterval(send, 100);
    parentPort.postMessage("started");
  } else {
    clearInterval(timer);
    await Promise.all(pending);
    await queue.close();
    if (failure) throw Error("A notice was rejected");
    parentPort.postMessage(sent);
    parentPort.close();
  }
});
parentPort.postMessage("ready");
