// Local execution paths. Both take canonical input and return the same output
// as the hosted job, because all three call allocate() from allocation.mjs.

import { Worker } from "node:worker_threads";
import { allocate } from "./allocation.mjs";

export class BridgeError extends Error {
  /** permanent: true means retrying the same job cannot succeed. */
  constructor(code, { permanent = false, terminal, message = code } = {}) {
    super(message);
    this.code = code;
    this.permanent = permanent || Boolean(terminal);
    this.terminal = terminal;
  }
}

/** The original behaviour: CPU work on the queue worker's event loop. */
export const inlineExecutor = Object.freeze({
  mode: "inline",
  async compute(input) {
    return allocate(input);
  },
});

/** The local repair: one short-lived thread per job, bounded by BullMQ concurrency. */
export function threadExecutor({
  timeoutMs = 10 * 60_000,
  maxOldGenerationSizeMb = 256,
} = {}) {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 3_600_000 ||
    !Number.isSafeInteger(maxOldGenerationSizeMb) ||
    maxOldGenerationSizeMb < 16 ||
    maxOldGenerationSizeMb > 4096
  ) {
    throw new RangeError("Invalid thread limits");
  }
  return Object.freeze({
    mode: "thread",
    compute(input) {
      return new Promise((resolve, reject) => {
        const worker = new Worker(
          new URL("./thread-entry.mjs", import.meta.url),
          {
            workerData: input,
            env: {},
            execArgv: [],
            resourceLimits: { maxOldGenerationSizeMb },
          },
        );
        let done = false;
        const finish = (error, output) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          worker.terminate().catch(() => {});
          error ? reject(error) : resolve(output);
        };
        const timer = setTimeout(
          () =>
            finish(
              new BridgeError("local_timeout", {
                terminal: "failed",
                message: `thread exceeded ${timeoutMs} ms`,
              }),
            ),
          timeoutMs,
        );
        worker.once("message", (m) =>
          m.ok
            ? finish(null, m.output)
            : finish(
                new BridgeError(m.code, {
                  permanent: m.permanent,
                  message: m.message,
                }),
              ),
        );
        worker.once("error", () => finish(new BridgeError("thread_crashed")));
        worker.once("exit", () => finish(new BridgeError("thread_exited")));
      });
    },
  });
}
