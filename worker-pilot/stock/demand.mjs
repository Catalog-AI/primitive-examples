// Synthetic demand for a teaching demo. Same random stream as jobs/inventory.ts.
const TRIALS = 100_000;
const SEED = 41;
const DAYS = 30;
const MODULUS = 2_147_483_647;
const MAX_DEMAND = 600; // 30 days of 0 to 20 units.

function assertInteger(name, value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}`);
  }
}

function assertHistogram(histogram) {
  if (!Array.isArray(histogram) || histogram.length !== MAX_DEMAND + 1) {
    throw new RangeError(`histogram must be an array of ${MAX_DEMAND + 1} counts`);
  }
  let total = 0;
  for (let demand = 0; demand <= MAX_DEMAND; demand++) {
    assertInteger(`histogram[${demand}]`, histogram[demand], 0, TRIALS);
    total += histogram[demand];
  }
  if (total !== TRIALS) throw new RangeError(`histogram counts must sum to ${TRIALS}`);
}

// Index is a month's total demand; value is how many months had that total.
export function simulate() {
  const histogram = Array.from({ length: MAX_DEMAND + 1 }, () => 0);
  let state = SEED; // Carries over between months.
  for (let trial = 0; trial < TRIALS; trial++) {
    let demand = 0;
    for (let day = 0; day < DAYS; day++) {
      state = (state * 48271) % MODULUS;
      demand += Math.floor((state * 21) / MODULUS);
    }
    histogram[demand]++;
  }
  return Object.freeze(histogram);
}

export function evaluate(histogram, stock, target) {
  assertHistogram(histogram);
  assertInteger("stock", stock, 0, MAX_DEMAND);
  assertInteger("target", target, 1, 100);

  let covered = 0;
  let totalShortfall = 0;
  for (let demand = 0; demand <= MAX_DEMAND; demand++) {
    if (demand <= stock) covered += histogram[demand];
    else totalShortfall += histogram[demand] * (demand - stock);
  }

  // Smallest stock covering at least target percent of the simulated months.
  const needed = (target * TRIALS) / 100;
  let threshold = 0;
  let priorCovered = 0;
  let atThreshold = histogram[0];
  while (atThreshold < needed) {
    threshold++;
    priorCovered = atThreshold;
    atThreshold += histogram[threshold];
  }

  return { stock, target, covered, stockouts: TRIALS - covered, totalShortfall, threshold, priorCovered, atThreshold };
}
