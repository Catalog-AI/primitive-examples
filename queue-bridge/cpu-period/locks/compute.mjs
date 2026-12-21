import { parentPort, workerData } from "node:worker_threads";
import { allocate } from "./jobs/allocation.mjs";
parentPort.postMessage(allocate(workerData));
