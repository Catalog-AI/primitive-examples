// Deterministic allocation of weekly warehouse capacity to synthetic SKUs.
// Pure JavaScript, integer arithmetic, no I/O. The same module runs inline,
// in a worker thread and inside the hosted job, so every path computes the
// same bytes.

import { createHash } from "node:crypto";

export const LIMITS = Object.freeze({
  maxOutputBytes: 65_536,
  maxInputBytes: 262_144, // hosted JSON input limit (256 KiB)
  maxSkus: 1200,
  maxWeeks: 52,
  maxWarehouses: 16,
  maxDemand: 100_000,
  maxCapacity: 10_000_000,
  maxPasses: 200_000,
});

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
export const KEY_PATTERN = /^qb-v1-[0-9a-f]{48}$/;
const HEX64 = /^[0-9a-f]{64}$/;

export class ValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.permanent = true; // the hosted runner and the bridge never retry these
  }
}

const fail = (message, code = "invalid_input") => {
  throw new ValidationError(code, message);
};

function fields(value, keys, name) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${name} must be an object`);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null)
    fail(`${name} must be a plain object`);
  const own = Object.keys(value);
  if (
    own.length !== keys.length ||
    !keys.every((k) => Object.hasOwn(value, k))
  ) {
    fail(`${name} must have exactly: ${keys.join(", ")}`);
  }
}
const int = (v, min, max, name) => {
  if (!Number.isSafeInteger(v) || v < min || v > max)
    fail(`${name} must be an integer from ${min} to ${max}`);
  return v;
};
const list = (v, min, max, name) => {
  if (!Array.isArray(v) || v.length < min || v.length > max)
    fail(`${name} must be an array of ${min}–${max} items`);
  for (let i = 0; i < v.length; i++)
    if (!Object.hasOwn(v, i)) fail(`${name} must have no holes`);
  return v;
};
const id = (v, name) => {
  if (typeof v !== "string" || !ID.test(v)) fail(`${name} must match ${ID}`);
  return v;
};

/** Strict parser. Returns a new object with a fixed key order (canonical JSON). */
export function parsePlanInput(value) {
  fields(
    value,
    ["v", "operationKey", "weeks", "passes", "warehouses", "skus"],
    "input",
  );
  if (value.v !== 1) fail("input.v must be 1");
  if (
    typeof value.operationKey !== "string" ||
    !KEY_PATTERN.test(value.operationKey)
  )
    fail("input.operationKey is invalid");
  const weeks = int(value.weeks, 1, LIMITS.maxWeeks, "weeks");
  const passes = int(value.passes, 0, LIMITS.maxPasses, "passes");
  const seen = new Set();
  const warehouses = list(
    value.warehouses,
    1,
    LIMITS.maxWarehouses,
    "warehouses",
  ).map((w, i) => {
    fields(w, ["id", "capacity"], `warehouses[${i}]`);
    const wid = id(w.id, `warehouses[${i}].id`);
    if (seen.has("w:" + wid)) fail(`duplicate warehouse ${wid}`);
    seen.add("w:" + wid);
    return {
      id: wid,
      capacity: int(
        w.capacity,
        0,
        LIMITS.maxCapacity,
        `warehouses[${i}].capacity`,
      ),
    };
  });
  const skus = list(value.skus, 1, LIMITS.maxSkus, "skus").map((s, i) => {
    fields(s, ["id", "priority", "demand"], `skus[${i}]`);
    const sid = id(s.id, `skus[${i}].id`);
    if (seen.has("s:" + sid)) fail(`duplicate sku ${sid}`);
    seen.add("s:" + sid);
    const demand = list(s.demand, weeks, weeks, `skus[${i}].demand`).map(
      (d, w) => int(d, 0, LIMITS.maxDemand, `skus[${i}].demand[${w}]`),
    );
    return {
      id: sid,
      priority: int(s.priority, 1, 100, `skus[${i}].priority`),
      demand,
    };
  });
  return {
    v: 1,
    operationKey: value.operationKey,
    weeks,
    passes,
    warehouses,
    skus,
  };
}

export function parseHostedInput(value) {
  const input = parsePlanInput(value);
  if (
    new TextEncoder().encode(JSON.stringify(input)).length >
    LIMITS.maxInputBytes
  ) {
    fail(`input exceeds ${LIMITS.maxInputBytes} bytes`, "input_too_large");
  }
  return input;
}

export const canonicalJson = (input) => JSON.stringify(parsePlanInput(input));
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");
export const inputDigest = (input) => sha256(canonicalJson(input));

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** `passes` caps the refinement work per week. Only the benchmark forces all passes. */
export function allocate(value, { signal, stopWhenStable = true } = {}) {
  const input = parsePlanInput(value);
  const { skus, warehouses, weeks, passes } = input;
  const S = skus.length;
  const H = warehouses.length;
  const cost = new Int32Array(S * H);
  for (let i = 0; i < S; i++) {
    for (let j = 0; j < H; j++)
      cost[i * H + j] = (fnv1a(skus[i].id + "@" + warehouses[j].id) % 97) + 1;
  }
  const order = [...skus.keys()].sort(
    (a, b) =>
      skus[b].priority - skus[a].priority || (skus[a].id < skus[b].id ? -1 : 1),
  );
  const pref = skus.map((_, i) =>
    [...warehouses.keys()].sort(
      (a, b) => cost[i * H + a] - cost[i * H + b] || a - b,
    ),
  );
  const alloc = new Int32Array(S * H);
  const left = new Int32Array(H);
  const allocated = new Array(S).fill(0);
  const unmet = new Array(S).fill(0);
  let totalCost = 0;
  let totalDemand = 0;
  const hash = createHash("sha256");
  const bytes = new Uint8Array(S * H * 4);
  const view = new DataView(bytes.buffer);

  for (let w = 0; w < weeks; w++) {
    signal?.throwIfAborted();
    alloc.fill(0);
    for (let j = 0; j < H; j++) left[j] = warehouses[j].capacity;
    // Greedy: higher priority first, cheapest warehouse first.
    for (const i of order) {
      let need = skus[i].demand[w];
      totalDemand += need;
      for (const j of pref[i]) {
        if (need === 0) break;
        const q = Math.min(need, left[j]);
        alloc[i * H + j] += q;
        left[j] -= q;
        need -= q;
      }
      unmet[i] += need;
    }
    // Refinement: pairwise swaps that keep every warehouse load and SKU total
    // unchanged and strictly lower cost.
    // Every S - 1 rounds enumerate all possible offsets. Without a
    // successful swap in a complete rotation, the allocation and the
    // inputs to every future comparison stay identical.
    let unchanged = 0;
    for (let p = 0; p < passes && S > 1; p++) {
      let changed = false;
      const offset = 1 + (p % (S - 1));
      for (let i = 0; i < S; i++) {
        const k = (i + offset) % S;
        for (let a = 0; a < H; a++) {
          if (alloc[i * H + a] === 0) continue;
          for (let b = 0; b < H; b++) {
            if (b === a || alloc[k * H + b] === 0) continue;
            const delta =
              cost[i * H + b] +
              cost[k * H + a] -
              cost[i * H + a] -
              cost[k * H + b];
            if (delta < 0) {
              changed = true;
              const q = Math.min(alloc[i * H + a], alloc[k * H + b]);
              alloc[i * H + a] -= q;
              alloc[i * H + b] += q;
              alloc[k * H + b] -= q;
              alloc[k * H + a] += q;
              if (alloc[i * H + a] === 0) break;
            }
          }
        }
      }
      unchanged = changed ? 0 : unchanged + 1;
      if (stopWhenStable && unchanged === S - 1) break;
    }
    for (let x = 0; x < S * H; x++) {
      const q = alloc[x];
      allocated[(x / H) | 0] += q;
      totalCost += q * cost[x];
      view.setInt32(x * 4, q, true);
    }
    hash.update(bytes);
  }
  const totalAllocated = allocated.reduce((a, b) => a + b, 0);
  return {
    v: 1,
    operationKey: input.operationKey,
    inputDigest: sha256(JSON.stringify(input)),
    totals: {
      demand: totalDemand,
      allocated: totalAllocated,
      unmet: totalDemand - totalAllocated,
      cost: totalCost,
    },
    skus: skus.map((s, i) => [s.id, allocated[i], unmet[i]]),
    checksum: hash.digest("hex"),
  };
}

/** Validates a result from any path against the operation that requested it. */
export function parseAllocationOutput(value, { operationKey, input }) {
  const plan = parsePlanInput(input);
  const bad = (m) => fail(m, "invalid_output");
  try {
    fields(
      value,
      ["v", "operationKey", "inputDigest", "totals", "skus", "checksum"],
      "output",
    );
    fields(
      value.totals,
      ["demand", "allocated", "unmet", "cost"],
      "output.totals",
    );
  } catch (e) {
    bad(e.message);
  }
  if (value.v !== 1) bad("output.v must be 1");
  if (value.operationKey !== operationKey || plan.operationKey !== operationKey)
    bad("output belongs to another operation");
  if (value.inputDigest !== inputDigest(plan))
    bad("output was computed from different input");
  if (typeof value.checksum !== "string" || !HEX64.test(value.checksum))
    bad("output.checksum is invalid");
  if (!Array.isArray(value.skus) || value.skus.length !== plan.skus.length)
    bad("output.skus does not match input");
  // Every SKU can use every warehouse. Priority and aggregate capacity
  // determine the fill count even after the expensive pairwise swaps.
  const capacity = plan.warehouses.reduce((sum, w) => sum + w.capacity, 0);
  const remaining = new Array(plan.weeks).fill(capacity);
  const expected = new Map();
  for (const s of [...plan.skus].sort(
    (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1),
  )) {
    let filled = 0;
    for (const [week, units] of s.demand.entries()) {
      const used = Math.min(units, remaining[week]);
      remaining[week] -= used;
      filled += used;
    }
    expected.set(s.id, filled);
  }
  let demand = 0;
  let allocated = 0;
  const skus = Array.from(value.skus, (row, i) => {
    const want = plan.skus[i];
    const total = want.demand.reduce((a, b) => a + b, 0);
    if (!Array.isArray(row) || row.length !== 3 || row[0] !== want.id)
      bad(`output.skus[${i}] does not match input`);
    if (
      !Number.isSafeInteger(row[1]) ||
      !Number.isSafeInteger(row[2]) ||
      row[1] < 0 ||
      row[2] < 0 ||
      row[1] + row[2] !== total
    ) {
      bad(`output.skus[${i}] totals are inconsistent`);
    }
    if (row[1] !== expected.get(want.id))
      bad("output allocation violates priority or capacity");
    demand += total;
    allocated += row[1];
    return [row[0], row[1], row[2]];
  });
  const t = value.totals;
  if (
    t.demand !== demand ||
    t.allocated !== allocated ||
    t.unmet !== demand - allocated
  )
    bad("output.totals are inconsistent");
  if (
    !Number.isSafeInteger(t.cost) ||
    t.cost < allocated ||
    t.cost > allocated * 97
  )
    bad("output.totals.cost is invalid");
  return {
    v: 1,
    operationKey,
    inputDigest: value.inputDigest,
    totals: { demand, allocated, unmet: t.unmet, cost: t.cost },
    skus,
    checksum: value.checksum,
  };
}
