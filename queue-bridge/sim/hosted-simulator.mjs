// Local stand-in for the subset of the SDK client the bridge uses:
// me(), runs.create(name, { input, idempotencyKey }) and runs.get(id).
// It mirrors the documented contract (same key and input → same run; same key
// with different input → 409 idempotency_conflict; network loss → status 0,
// outcome unknown). It simulates one attempt and fingerprints the supplied
// bytes, so this fixture is stricter about JSON key order than the API.

import { createHash, randomBytes } from "node:crypto";

export class SimulatedJobsError extends Error {
  constructor(status, error) {
    super(error.message);
    this.status = status;
    this.code = error.code;
    this.error = error;
  }
}

export function createHostedSimulator({ jobs, autoRun = true }) {
  const byKey = new Map();
  const runs = new Map();
  const queued = [];
  const pending = new Set();
  let lostAcks = 0;
  let failRuns = 0;
  const counters = { createCalls: 0, runsStarted: 0 };

  async function execute(run, input) {
    const def = jobs[run.job];
    run.status = "running";
    counters.runsStarted++;
    try {
      if (failRuns > 0) {
        failRuns--;
        throw Object.assign(new Error("injected failure"), {
          code: "injected",
        });
      }
      const parsed = def.input.parse(input);
      const ctx = {
        runId: run.id,
        attemptId: "att_sim",
        attempt: 1,
        signal: new AbortController().signal,
        log() {},
        async progress() {},
      };
      run.output = JSON.parse(JSON.stringify(await def.run(parsed, ctx)));
      run.status = "succeeded";
    } catch (error) {
      run.status = "failed";
      run.error = {
        code: String(error?.code ?? "failed"),
        message: "run failed",
      };
    }
  }
  const start = (run, input) => {
    const p = new Promise((r) => setImmediate(r)).then(() =>
      execute(run, input),
    );
    pending.add(p);
    p.finally(() => pending.delete(p));
  };

  const client = {
    baseUrl: "https://simulator.invalid",
    me: async () => ({
      workspaceId: "demo",
      projectId: "example",
      environment: "development",
    }),
    runs: {
      async create(name, { input, idempotencyKey } = {}) {
        counters.createCalls++;
        if (
          typeof idempotencyKey !== "string" ||
          !/^[\w.:/-]{1,128}$/.test(idempotencyKey)
        ) {
          throw new TypeError(
            "Use a stable idempotency key of 1–128 plain characters.",
          );
        }
        if (!jobs[name])
          throw new SimulatedJobsError(404, {
            code: "not_found",
            message: "Job not found",
          });
        const fingerprint = createHash("sha256")
          .update(JSON.stringify({ name, input }))
          .digest("hex");
        let entry = byKey.get(idempotencyKey);
        if (entry && entry.fingerprint !== fingerprint) {
          throw new SimulatedJobsError(409, {
            code: "idempotency_conflict",
            message: "Use the original input or choose a new request key.",
          });
        }
        if (!entry) {
          const run = {
            id: "run_" + randomBytes(16).toString("hex"),
            job: name,
            versionId: "ver_" + "0".repeat(32),
            status: "queued",
            createdAt: new Date().toISOString(),
            output: null,
            error: null,
          };
          run.statusUrl = "/v1/runs/" + run.id;
          runs.set(run.id, run);
          entry = { fingerprint, runId: run.id };
          byKey.set(idempotencyKey, entry);
          autoRun ? start(run, input) : queued.push([run, input]);
        }
        if (lostAcks > 0) {
          lostAcks--;
          throw new SimulatedJobsError(0, {
            code: "UNREACHABLE",
            message: "Check the API origin and connectivity.",
            retryable: true,
            outcome: "unknown",
          });
        }
        const run = runs.get(entry.runId);
        return {
          id: run.id,
          job: run.job,
          versionId: run.versionId,
          status: run.status,
          createdAt: run.createdAt,
          statusUrl: run.statusUrl,
        };
      },
      async get(id) {
        const run = runs.get(id);
        if (!run)
          throw new SimulatedJobsError(404, {
            code: "not_found",
            message: "Run not found",
          });
        return structuredClone(run);
      },
    },
  };

  return {
    client,
    counters,
    loseNextAcks(n) {
      lostAcks = n;
    },
    failNextRuns(n) {
      failRuns = n;
    },
    /** With autoRun false, start every queued run. */
    release() {
      for (const [run, input] of queued.splice(0)) start(run, input);
    },
    async settle() {
      while (pending.size) await Promise.all([...pending]);
    },
    runCount: () => runs.size,
  };
}
