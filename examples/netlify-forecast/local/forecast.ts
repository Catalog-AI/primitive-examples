// Same inventory simulation as jobs/stock-year.ts, using pairs of 32-bit words.
// The 64-bit generator state is held as two 32-bit halves (int32 bit patterns).

const BLOCK_YEARS = 10000;

// Multiplier 6364136223846793005 = 0x5851F42D_4C957F2D
const MUL_HI = 0x5851f42d;
const MUL_LO = 0x4c957f2d;
const MUL_LO_1 = 0x4c95; // upper 16 bits of MUL_LO
const MUL_LO_0 = 0x7f2d; // lower 16 bits of MUL_LO

// Increment 1442695040888963407 = 0x14057B7E_F767814F
const INC_HI = 0x14057b7e;
const INC_LO_1 = 0xf767;
const INC_LO_0 = 0x814f;

// Runs whole years, advances `state` in place and returns the stockout count.
function runYears(state: { hi: number, lo: number }, reserve: number, years: number) {
  let hi = state.hi;
  let lo = state.lo;
  let stockouts = 0;

  for (let year = 0; year < years; year++) {
    let stock = reserve;
    let short = false;

    for (let day = 0; day < 365; day++) {
      // state = (state * multiplier + increment) mod 2^64
      //
      // Bounds. lo0 and lo1 are at most 65535 and both halves of MUL_LO are
      // below 2^15, so each partial product is below 2^31 and Math.imul returns
      // it in full. The sums are also below 2^31.
      //   c0    <= 65535 * 0x7F2D + 0x814F           = 2133656098
      //   c1    <= 65535 * 0x4C95 + 32557            = 1284846232
      //   c2    <= 65535 * 0x7F2D + 65535 + 0xF767   = 2133751865
      //   carry <= 65535 * 0x4C95 + 19605 + 32558    = 1284865838
      const lo0 = lo & 0xffff;
      const lo1 = lo >>> 16;
      const c0 = Math.imul(lo0, MUL_LO_0) + INC_LO_0;
      const c1 = Math.imul(lo0, MUL_LO_1) + (c0 >>> 16);
      const c2 = Math.imul(lo1, MUL_LO_0) + (c1 & 0xffff) + INC_LO_1;
      const carry = Math.imul(lo1, MUL_LO_1) + (c1 >>> 16) + (c2 >>> 16);

      // This sum can leave the int32 range. Each imul
      // term has magnitude <= 2^31 and INC_HI + carry < 2^31, so the total has
      // magnitude < 2^33, far below 2^53. `| 0` then reduces it mod 2^32.
      hi = (Math.imul(hi, MUL_LO) + Math.imul(lo, MUL_HI) + INC_HI + carry) | 0;
      lo = (c2 << 16) | (c0 & 0xffff);

      // demand = floor(unsigned hi * 21 / 2^32), from 0 to 20.
      // Split at 16 bits. Every intermediate is below 21 * 2^16.
      const demand = ((hi >>> 16) * 21 + (((hi & 0xffff) * 21) >>> 16)) >>> 16;
      stock += 10 - demand;
      if (stock < 0) short = true;
    }

    if (short) stockouts++;
  }

  state.hi = hi;
  state.lo = lo;
  return stockouts;
}

function within(n: unknown, low: number, high: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= low && n <= high;
}

export async function forecast(value: unknown, signal?: Pick<AbortSignal, "throwIfAborted">) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== 3 || !["seed", "reserve", "years"].every(key => Object.hasOwn(value, key))) {
    throw new Error("Expected just a seed, reserve and number of years");
  }
  const { seed, reserve, years } = value as Record<string, unknown>;
  if (!within(seed, 1, 2147483646) || !within(reserve, 0, 3650) || !within(years, 1, 100000000)) {
    throw new Error("Check the seed, reserve and number of years");
  }
  const state = { hi: 0, lo: seed };
  let stockouts = 0;

  for (let done = 0; done < years; done += BLOCK_YEARS) {
    await new Promise(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    stockouts += runYears(state, reserve, Math.min(BLOCK_YEARS, years - done));
  }

  return { seed, reserve, years, stockouts };
}
