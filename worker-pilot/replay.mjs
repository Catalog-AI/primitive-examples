const MAX_ROWS = 10_000;
const MAX_MS = 86_400_000;
const MAX_SLOTS = 64;
const MAX_TEXT_BYTES = 256 * 1024;

const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// Returns a reason that never includes the offending value, or null.
function rowProblem(arrivalMs, runMs, previousArrivalMs) {
  if (!inRange(arrivalMs, 0, MAX_MS)) return `arrival must be an integer from 0 to ${MAX_MS}`;
  if (!inRange(runMs, 1, MAX_MS)) return `run must be an integer from 1 to ${MAX_MS}`;
  if (arrivalMs < previousArrivalMs) return 'arrival is earlier than the previous row';
  return null;
}

// Nearest rank. Integer multiplication first avoids 0.95 rounding errors.
const p95 = (sorted) => sorted[Math.ceil((sorted.length * 95) / 100) - 1];

/** Replays [arrivalMs, runMs] pairs through a FIFO queue with a fixed number of slots. */
export function replay(rows, options) {
  const { slots, deadlineMs } = options ?? {};
  if (!inRange(slots, 1, MAX_SLOTS)) {
    throw new RangeError(`slots must be an integer from 1 to ${MAX_SLOTS}`);
  }
  if (!inRange(deadlineMs, 1, MAX_MS)) {
    throw new RangeError(`deadlineMs must be an integer from 1 to ${MAX_MS}`);
  }
  if (!Array.isArray(rows)) throw new TypeError('rows must be an array');
  if (!inRange(rows.length, 1, MAX_ROWS)) {
    throw new RangeError(`rows must contain 1 to ${MAX_ROWS} entries`);
  }

  const freeAt = new Array(slots).fill(0);
  const schedule = [];
  let previousArrivalMs = 0;
  let late = 0;
  let lastFinishMs = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length !== 2) {
      throw new TypeError(`row ${i + 1}: expected [arrivalMs, runMs]`);
    }
    const [arrivalMs, runMs] = row;
    const problem = rowProblem(arrivalMs, runMs, previousArrivalMs);
    if (problem) throw new RangeError(`row ${i + 1}: ${problem}`);
    previousArrivalMs = arrivalMs;

    let slot = 0;
    for (let s = 1; s < slots; s++) {
      if (freeAt[s] < freeAt[slot]) slot = s;
    }

    const startMs = Math.max(arrivalMs, freeAt[slot]);
    const finishMs = startMs + runMs;
    const totalMs = finishMs - arrivalMs;
    freeAt[slot] = finishMs;
    if (totalMs > deadlineMs) late++;
    lastFinishMs = Math.max(lastFinishMs, finishMs);
    schedule.push({ slot, startMs, finishMs, waitMs: startMs - arrivalMs, totalMs });
  }

  const waits = schedule.map((job) => job.waitMs).sort((a, b) => a - b);
  const totals = schedule.map((job) => job.totalMs).sort((a, b) => a - b);

  return {
    count: schedule.length,
    slots,
    late,
    p95WaitMs: p95(waits),
    p95TotalMs: p95(totals),
    maxWaitMs: waits.at(-1),
    maxTotalMs: totals.at(-1),
    lastFinishMs,
    schedule,
  };
}

/** Parses "arrivalMs,runMs" lines into rows for replay(). */
export function parseTrace(text) {
  if (typeof text !== 'string') throw new TypeError('trace must be a string');
  // Accepted lines are ASCII, so length equals UTF-8 bytes for any valid trace.
  if (text.length > MAX_TEXT_BYTES) throw new RangeError('trace exceeds 256 KiB');
  if (text === '') throw new SyntaxError('trace is empty');

  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  if (lines.length > MAX_ROWS) {
    throw new RangeError(`line ${MAX_ROWS + 1}: more than ${MAX_ROWS} rows`);
  }

  let previousArrivalMs = 0;
  return lines.map((line, i) => {
    const match = /^(0|[1-9]\d*),(0|[1-9]\d*)$/.exec(line);
    if (!match) {
      throw new SyntaxError(`line ${i + 1}: expected two unsigned integers separated by a comma`);
    }
    const arrivalMs = Number(match[1]);
    const runMs = Number(match[2]);
    const problem = rowProblem(arrivalMs, runMs, previousArrivalMs);
    if (problem) throw new RangeError(`line ${i + 1}: ${problem}`);
    previousArrivalMs = arrivalMs;
    return [arrivalMs, runMs];
  });
}
