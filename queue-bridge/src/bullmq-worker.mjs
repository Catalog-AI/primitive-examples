import { ValidationError } from "./allocation.mjs";
import { BridgeError } from "./executors.mjs";
import { JOB_NAME } from "./bridge.mjs";

// On a shared queue dispatch only JOB_NAME here from the existing processor.
export function createPlanProcessor({ UnrecoverableError, bridge }) {
  return async (job) => {
    if (job.name !== JOB_NAME) throw new UnrecoverableError("invalid_job");
    try {
      return await bridge.processPlanJob(job.data);
    } catch (error) {
      // Redis stores failure messages and stacks. Do not propagate a raw
      // SDK/SQL exception, a plan, a credential, or an allocation report.
      const known =
        error instanceof BridgeError || error instanceof ValidationError;
      const code = known ? error.code : "bridge_unavailable";
      if (known && error.permanent) throw new UnrecoverableError(code);
      throw new Error(code);
    }
  };
}

// Dedicated queue only.
export function createPlanWorker({
  Worker,
  UnrecoverableError,
  queueName,
  connection,
  bridge,
  concurrency = 2,
  workerOptions = {},
}) {
  return new Worker(
    queueName,
    createPlanProcessor({ UnrecoverableError, bridge }),
    {
      ...workerOptions,
      connection,
      concurrency,
    },
  );
}
