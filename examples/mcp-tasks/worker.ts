import { parentPort, workerData } from "node:worker_threads";
import { input, simulate } from "./risk.ts";

const { stock } = input.parse(workerData);
parentPort!.postMessage(simulate(stock, new AbortController().signal));
