import { defineJob } from "@primitivesystemsdev/sdk";

type Shift = { orders: number; minutes: number };

function parse(value: unknown): Shift {
  if (!value || typeof value !== "object" || !("orders" in value) || !("minutes" in value) ||
      Object.keys(value).length !== 2) throw Error("Expected orders and minutes");
  const { orders, minutes } = value;
  if (typeof orders !== "number" || !Number.isInteger(orders) || orders < 1 || orders > 500 ||
      typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 3000) {
    throw Error("Expected 1–500 orders and 1–3000 minutes");
  }
  return { orders, minutes };
}

// Try the same synthetic packing times on every run, two to seven minutes per order.
function simulate({ orders, minutes }: Shift) {
  const shifts = 10_000;
  let seed = 41;
  let late = 0;
  for (let i = 0; i < shifts; i++) {
    let needed = 0;
    for (let j = 0; j < orders; j++) {
      seed = (seed * 48271) % 2147483647;
      needed += 2 + Math.floor((seed / 2147483647) * 6);
    }
    if (needed > minutes) late++;
  }
  return { shifts, late };
}

export default defineJob({
  name: "shift-risk",
  timeoutSeconds: 60,
  maxAttempts: 1,
  input: { parse },
  async run(input: Shift) {
    return simulate(input);
  },
});
