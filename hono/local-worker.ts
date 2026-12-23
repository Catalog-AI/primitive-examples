// A local thread for the synthetic example, separate from the HTTP request.
import { parentPort, workerData } from "node:worker_threads";
import { input, simulate } from "./jobs/capacity.ts";

const { perMinute } = input.parse(workerData);
parentPort!.postMessage(simulate(perMinute, new AbortController().signal));
