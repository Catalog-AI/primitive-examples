// Only the local transport fixture needs this stand-in for a hosted runner.
import { parentPort, workerData } from "node:worker_threads";
import job from "./shift.js";

const output = await job.run(job.input.parse(workerData.input), {
  runId: workerData.runId,
  attemptId: "attempt_local",
  attempt: 1,
  signal: new AbortController().signal,
  log() {},
  async progress() {},
  artifacts: {
    async put() { throw Error("No files expected"); },
    async commit() { throw Error("No files expected"); },
  },
});
parentPort!.postMessage(output);
