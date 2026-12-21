import { parentPort, workerData } from "node:worker_threads";
import calculate from "./allocation-task.mjs";

parentPort.postMessage(calculate(workerData));
