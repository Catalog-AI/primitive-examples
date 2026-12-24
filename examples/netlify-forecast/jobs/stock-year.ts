import { defineJob } from "@primitivesystemsdev/sdk";

// Replenish ten units each morning. How often does demand exhaust the reserve?
function within(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}

export default defineJob({
  name: "stock-year",
  timeoutSeconds: 1800,
  maxAttempts: 1,
  input: {
    parse(value: unknown) {
      const { seed, reserve, years } = (value ?? {}) as Record<string, unknown>;
      if (!value || typeof value !== "object" || Array.isArray(value) ||
          Object.keys(value).length !== 3 || !within(seed, 1, 2147483646) ||
          !within(reserve, 0, 3650) || !within(years, 1, 100000000)) {
        throw new Error("Expected a seed, reserve and number of years");
      }
      return { seed, reserve, years };
    },
  },
  async run({ seed, reserve, years }, ctx) {
    let state = BigInt(seed);
    let stockouts = 0;
    for (let year = 0; year < years; year++) {
      if (year % 10000 === 0) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        ctx.signal.throwIfAborted();
      }
      let stock = reserve;
      let short = false;
      for (let day = 0; day < 365; day++) {
        // Use the high bits of a seeded 64-bit generator for demand from 0 to 20.
        state = BigInt.asUintN(64, state * 6364136223846793005n + 1442695040888963407n);
        stock += 10 - Math.floor(Number(state >> 32n) * 21 / 4294967296);
        if (stock < 0) short = true;
      }
      if (short) stockouts++;
    }
    return { seed, reserve, years, stockouts };
  },
});
