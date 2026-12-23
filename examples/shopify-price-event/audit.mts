// A hypothetical promotion model. Apply each chosen reduction to the remaining
// amount. Compare exact products without rounding intermediate prices.
const offers = [5n, 10n, 15n, 20n];

function units(value: string) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(value)) throw new Error("Invalid price.");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(4, "0"));
}

export function audit(input: { price: string; compareAtPrice: string | null }) {
  const now = units(input.price);
  const list = input.compareAtPrice === null ? now : units(input.compareAtPrice);
  const reference = list > now ? list : now;
  let combinations = 0;
  let belowHalf = 0;

  // Explore both choices for each offer without materializing all subsets.
  function visit(index: number, numerator: bigint, denominator: bigint) {
    if (index === offers.length) {
      combinations++;
      if (2n * numerator < reference * denominator) belowHalf++;
      return;
    }
    visit(index + 1, numerator, denominator);
    visit(index + 1, numerator * (100n - offers[index]!), denominator * 100n);
  }
  visit(0, now, 1n);
  return { combinations, belowHalf };
}
