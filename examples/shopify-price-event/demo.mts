import { requestJobChecked, readJobResult, type Receipt } from "./first-job/client.mjs";
import { priceAction } from "./price-action.mts";
import { delivery, scope } from "./sample.mts";

// Local exercise only. Never use this stand-in verifier in a web route.
const observed: { receipt?: Receipt } = {};
const action = priceAction(scope, async () => delivery(), async (...args) => {
  const saved = await requestJobChecked(...args);
  if (saved.ok) observed.receipt = saved.receipt;
  return saved;
});
const request = new Request("https://example.invalid/webhooks/products/update", { method: "POST" });
const response = await action({ request });
console.log(`HTTP ${response.status}`);
if (!response.ok) process.exitCode = 1;

// Only this offline client inspects the result, after the action returns.
if (observed.receipt?.status === "succeeded") {
  const read = await readJobResult(observed.receipt);
  const result = read.ok ? read.value : null;
  if (!result || typeof result !== "object" || !("combinations" in result) ||
      !("belowHalf" in result) || !Number.isSafeInteger(result.combinations) ||
      !Number.isSafeInteger(result.belowHalf)) throw new Error("Missing summary.");
  console.log(`${result.belowHalf} of ${result.combinations} combinations below half.`);
}
