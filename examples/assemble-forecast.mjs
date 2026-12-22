function integer(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

// The caller binds version to one immutable ordered input list and calculation.
// Coverage and bounds cannot prove that a worker performed the arithmetic.
export function assembleForecast({ version, inputs, chunkSize }, chunks) {
  if (
    typeof version !== "string" ||
    !version.trim() ||
    !Array.isArray(inputs) ||
    !integer(inputs.length, 1, 120) ||
    !integer(chunkSize, 1, 120)
  )
    throw Error("Invalid forecast plan");

  for (const input of inputs) {
    if (
      !integer(input?.seed, 1, 2147483646) ||
      !integer(input.stock, 0, 10000) ||
      !integer(input.trials, 1, 100000)
    )
      throw Error("Invalid forecast input");
  }

  const rows = [];
  for (const chunk of chunks) {
    if (chunk?.version !== version) throw Error("Wrong forecast version");
    const { start, rows: part } = chunk;
    if (
      !integer(start, 0, inputs.length - 1) ||
      start % chunkSize ||
      !Array.isArray(part) ||
      part.length !== Math.min(chunkSize, inputs.length - start)
    )
      throw Error("Invalid chunk range");

    for (let offset = 0; offset < part.length; offset++) {
      const index = start + offset;
      const { seed, stock, trials } = inputs[index];
      const row = part[offset];
      if (
        row?.index !== index ||
        row.seed !== seed ||
        row.stock !== stock ||
        row.trials !== trials
      )
        throw Error("Wrong forecast row at " + index);

      const { stockouts, totalShortfall } = row;
      // Thirty days of at most 20 units each. Every stockout costs at least one.
      if (
        !integer(stockouts, 0, trials) ||
        !integer(
          totalShortfall,
          stockouts,
          stockouts * Math.max(0, 600 - stock),
        )
      )
        throw Error("Impossible forecast at " + index);

      const prior = rows[index];
      if (
        prior &&
        (prior.stockouts !== stockouts ||
          prior.totalShortfall !== totalShortfall)
      )
        throw Error("Conflicting forecast at " + index);
      rows[index] = { index, seed, stock, trials, stockouts, totalShortfall };
    }
  }

  // Each accepted chunk covers its entire range, including the shorter last one.
  const missing = [];
  for (let start = 0; start < inputs.length; start += chunkSize)
    if (!rows[start]) missing.push(start);
  if (missing.length) return { complete: false, missing };

  const totals = { trials: 0, stockouts: 0, totalShortfall: 0 };
  for (const row of rows) {
    totals.trials += row.trials;
    totals.stockouts += row.stockouts;
    totals.totalShortfall += row.totalShortfall;
  }
  return { complete: true, rows, totals };
}
