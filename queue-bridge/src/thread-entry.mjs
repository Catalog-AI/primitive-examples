import { parentPort, workerData } from "node:worker_threads";
import { allocate } from "./allocation.mjs";

try {
  parentPort.postMessage({ ok: true, output: allocate(workerData) });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    code: typeof error?.code === "string" ? error.code : "compute_failed",
    permanent: error?.permanent === true,
    message:
      error?.permanent === true ? String(error.message) : "allocation failed",
  });
}
