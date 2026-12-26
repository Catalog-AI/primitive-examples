const GUIDE = "https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md#";
const YES_NO = [true, false];

// Every fact is required. The caller states them. Nothing here inspects a project.
const FACTS = {
  mayRunInRequest: YES_NO, // Fits the request budget and may stop with the request.
  existingQueueMeetsDeadline: YES_NO, // False if there is no queue.
  mayRunInBrowser: YES_NO, // Safe in the browser. May stop with the tab.
  sharedPrivateDisk: YES_NO, // App and worker share private, persistent local disk.
  calculation: ["standalone_typescript", "other"], // Standalone: no network, files, native code or side effects.
  jobSize: ["small", "large", "unknown"], // Small includes request wrappers, result size and runtime.
  data: ["non_sensitive", "sensitive", "unknown"],
};
const KEYS = Object.keys(FACTS);
const INVALID_INPUT =
  `Invalid input. Provide exactly these fields: ${KEYS.map((key) => `${key} (${FACTS[key].join(", ")})`).join("; ")}.`;

const ROUTES = {
  inline: {
    reason: "Keep the work in the request. It fits the time budget and can stop with the request.",
    nextCheck: "Run your largest expected input locally while a second request is in flight. Both should finish on time.",
    guide: "would-a-worker-thread-be-enough",
  },
  existing_queue: {
    reason: "Keep the queue you already run. It meets the deadline.",
    nextCheck: "In local development, stop the worker, save one synthetic job and start the worker again. It should finish the job without a second submission.",
    guide: "choose-where-the-job-runs",
  },
  browser: {
    reason: "Use a Web Worker in the browser. Closing the tab can stop the work. Confirm the user may see both the code and the data.",
    nextCheck: "Run it locally with synthetic data, close the tab midway and reopen the page. Check that starting over is acceptable and gives the expected result.",
    guide: "where-will-the-worker-run",
  },
  local_worker: {
    reason: "Keep the queue in a private directory on persistent local disk that both processes can write to. Save the request and its owner before returning 202. Run the worker in a separate process.",
    nextCheck: "Save one synthetic job locally, stop the app and start the worker. Restart the app and expect one result under the original ID.",
    guide: "where-will-the-worker-run",
  },
  database_queue: {
    reason: "Save the request and its owner in a durable database. A worker can claim jobs from that table. Check that the worker can handle the data, size and dependencies.",
    nextCheck: "Save a synthetic job in a local test database. Stop the app, run a worker and check that only the owner can read the result.",
    guide: "will-the-job-finish-if-the-customer-never-retries",
  },
  compare_hosted: {
    reason: "Compare a hosted Primitive job with a worker that polls your database. You have a small, non-sensitive TypeScript calculation. Keep ownership and request IDs in your app. Uploading code or data needs separate approval.",
    nextCheck: "Run a synthetic input locally in the app and in a standalone process. Compare results and check current limits and price before choosing a host.",
    guide: "take-the-finished-calculation-to-a-serverless-app",
  },
};

function check(condition) {
  if (!condition) throw new TypeError(INVALID_INPUT);
}

// Reads the property descriptor so that accessors are rejected, not run.
function readFact(input, key) {
  const property = Object.getOwnPropertyDescriptor(input, key);
  check(property?.enumerable && Object.hasOwn(property, "value"));
  check(FACTS[key].includes(property.value));
  return property.value;
}

function readInput(input) {
  try {
    check([Object.prototype, null].includes(Object.getPrototypeOf(input)));
    check(Reflect.ownKeys(input).length === KEYS.length);
    return Object.fromEntries(KEYS.map((key) => [key, readFact(input, key)]));
  } catch {
    // Drop the original error: a hostile object could put its own text there.
    throw new TypeError(INVALID_INPUT);
  }
}

// Preserve a working queue. Consider hosting only when the stated constraints fit.
function selectPath(facts) {
  if (facts.existingQueueMeetsDeadline) return "existing_queue";
  if (facts.mayRunInRequest) return "inline";
  if (facts.mayRunInBrowser) return "browser";
  if (facts.sharedPrivateDisk) return "local_worker";
  const canCompareHosted = facts.calculation === "standalone_typescript" &&
    facts.jobSize === "small" && facts.data === "non_sensitive";
  return canCompareHosted ? "compare_hosted" : "database_queue";
}

export function choose(input) {
  const path = selectPath(readInput(input));
  const { reason, nextCheck, guide } = ROUTES[path];
  return { path, reason, nextCheck, guide: GUIDE + guide };
}

export function describePlacement({ reason, nextCheck, guide }) {
  return [reason, nextCheck, guide].join("\n");
}
