import { parseTrace, replay } from "@primitivesystemsdev/first-worker/worker-pilot/replay.mjs";
import { demoTrace } from "@primitivesystemsdev/first-worker/worker-pilot/scenarios.mjs";

const MAX_MS = 86_400_000;
const MAX_WORKERS = 64;
const MAX_JOBS = 128;
const INVALID_INPUT =
  `Invalid input. Provide source ("example" or "timings"), deadlineMs (1 to ${MAX_MS}) and maxWorkers ` +
  `(1 to ${MAX_WORKERS}). Only "timings" takes jobs. Provide 1 to ${MAX_JOBS} items in arrival order, each with ` +
  `arrivalMs (0 to ${MAX_MS}) and runMs (1 to ${MAX_MS}). Use whole numbers and no other fields.`;

function check(condition) {
  if (!condition) throw new TypeError(INVALID_INPUT);
}

function readInteger(value, min, max) {
  check(Number.isSafeInteger(value) && value >= min && value <= max);
  return value;
}

// Reads the property descriptor so that accessors are rejected, not run.
function readOwn(object, key) {
  const property = Object.getOwnPropertyDescriptor(object, key);
  check(property?.enumerable && Object.hasOwn(property, "value"));
  return property.value;
}

function readRecord(value, keys) {
  check([Object.prototype, null].includes(Object.getPrototypeOf(value)));
  check(Reflect.ownKeys(value).length === keys.length);
  return Object.fromEntries(keys.map((key) => [key, readOwn(value, key)]));
}

function readRows(jobs) {
  check(Array.isArray(jobs));
  const length = readInteger(jobs.length, 1, MAX_JOBS);
  check(Reflect.ownKeys(jobs).length === length + 1); // Every index, plus "length".
  let previousArrivalMs = 0;
  return Array.from({ length }, (_, index) => {
    const job = readRecord(readOwn(jobs, index), ["arrivalMs", "runMs"]);
    previousArrivalMs = readInteger(job.arrivalMs, previousArrivalMs, MAX_MS);
    return [previousArrivalMs, readInteger(job.runMs, 1, MAX_MS)];
  });
}

function readInput(input) {
  try {
    const source = readOwn(input, "source");
    check(source === "example" || source === "timings");
    const keys = ["source", "deadlineMs", "maxWorkers"];
    const record = readRecord(input, source === "timings" ? [...keys, "jobs"] : keys);
    return {
      source,
      deadlineMs: readInteger(record.deadlineMs, 1, MAX_MS),
      maxWorkers: readInteger(record.maxWorkers, 1, MAX_WORKERS),
      rows: source === "timings" ? readRows(record.jobs) : parseTrace(demoTrace),
    };
  } catch {
    // Drop the original error: a hostile object could put its own text there.
    throw new TypeError(INVALID_INPUT);
  }
}

export function plan(input) {
  const { source, deadlineMs, maxWorkers, rows } = readInput(input);
  const comparisons = Array.from({ length: maxWorkers }, (_, index) => {
    const { count, schedule, ...summary } = replay(rows, { slots: index + 1, deadlineMs });
    return summary;
  });
  return {
    source,
    deadlineMs,
    maxWorkers,
    count: rows.length,
    lateEvenWithoutWaiting: rows.filter(([, runMs]) => runMs > deadlineMs).length,
    firstOnTimeSlots: comparisons.find(({ late }) => late === 0)?.slots ?? null,
    comparisons,
  };
}

const plural = (number, noun) => `${number} ${noun}${number === 1 ? "" : "s"}`;
const seconds = (ms) => plural(ms / 1000, "second");

export function describe(result) {
  const { source, deadlineMs, maxWorkers, count, lateEvenWithoutWaiting, comparisons, firstOnTimeSlots } = result;
  const subject = source === "example" ? "The example" : "This trace";
  const jobs = plural(count, "job");
  const outcome = ({ slots, late, maxWaitMs, maxTotalMs }) =>
    `With ${plural(slots, "worker")}, ${plural(late, "job")} ${late === 1 ? "finishes" : "finish"} late. The longest wait is ${seconds(maxWaitMs)} and the longest total time is ${seconds(maxTotalMs)}.`;

  const selected = firstOnTimeSlots ?? maxWorkers;
  let answer = `The smallest count that meets every deadline is ${selected}.`;
  if (lateEvenWithoutWaiting) {
    answer = `${lateEvenWithoutWaiting} of ${count} ${lateEvenWithoutWaiting === 1 ? "exceeds" : "exceed"} the deadline even without waiting. More workers cannot fix those run times.`;
  } else if (!firstOnTimeSlots) {
    answer = `The queue needs more than ${plural(maxWorkers, "worker")} at this speed. Each job fits the deadline by itself.`;
  }
  const lines = [
    `${subject} has ${jobs} with ${seconds(deadlineMs)} from arrival to finish. ${answer}`,
    outcome(comparisons[selected - 1]),
  ];
  if (selected > 1) lines.push(outcome(comparisons[selected - 2]));
  lines.push("This estimate assumes a single queue in arrival order and equal worker speeds. It excludes startup, retries and contention.");
  return lines.join("\n");
}
