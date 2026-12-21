import { Worker } from "node:worker_threads";
import { forecast, type Result, type Snapshot } from "./jobs/model.js";

// One synthetic fixture per UTC day. No queries against customer analytics.
export function sample(day: string): Snapshot {
  return {
    seed: Number(day.replaceAll("-", "")),
    units: [
      81, 99, 90, 102, 108, 126, 112, 85, 91, 93, 95, 110, 127, 121, 88, 94, 95, 101, 108, 124, 115,
      90, 92, 96, 97, 109, 136, 119,
    ],
  };
}

export type Intent = { id: string; input: Snapshot; runId: string | null };
export type Step =
  | { state: "pending"; runId: string }
  | { state: "stopped"; runId?: string }
  | { state: "ready"; result: Result };
export type Runner = { target: string; step(intent: Intent): Promise<Step> };

// Wasp bundles its server into one file. Use only our own static function as
// worker code. All variable data goes through the structured-clone boundary.
const workerModule = new URL(
  "data:text/javascript," +
    encodeURIComponent(`
  import { parentPort, workerData } from "node:worker_threads";
  parentPort.postMessage((${forecast.toString()})(workerData));
`),
);

export const local: Runner = {
  target: "local-v1",
  step({ input }) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(workerModule, {
        workerData: input,
        execArgv: [],
        env: {},
      });
      worker.once("message", (result) => resolve({ state: "ready", result }));
      worker.once("error", reject);
      worker.once("exit", (code) => reject(new Error(`Forecast worker exited (${code})`)));
    });
  },
};
