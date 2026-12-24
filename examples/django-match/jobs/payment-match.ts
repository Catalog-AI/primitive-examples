import { calculate } from "./calculation.ts";

type Batch = Parameters<typeof calculate>[0];

const cents = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 250_000;

export default {
  name: "payment-match", timeoutSeconds: 30, maxAttempts: 1,
  input: {
    parse(value: unknown): Batch {
      const row = value as Record<string, unknown>;
      if (!row || typeof row !== "object" || Array.isArray(row) ||
          Object.keys(row).length !== 2 || !Object.hasOwn(row, "payment") ||
          !Object.hasOwn(row, "invoices") || !cents(row.payment) ||
          !Array.isArray(row.invoices) || !row.invoices.length ||
          row.invoices.length > 100 || ![...row.invoices].every(cents)) {
        throw new Error("Expected a payment and 1–100 invoices in whole cents from 1 to 250000.");
      }
      return { invoices: row.invoices, payment: row.payment };
    },
  },
  async run(batch: Batch, context?: { signal: AbortSignal }) {
    context?.signal.throwIfAborted();
    return calculate(batch);
  },
};
