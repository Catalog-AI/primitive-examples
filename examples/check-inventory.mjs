import assert from "node:assert/strict";
import inventory from "../jobs/inventory.ts";
const input = inventory.input.parse({ seed: 41, stock: 300, trials: 100000 });
const simulate = (input, signal = new AbortController().signal) =>
  inventory.run(input, { signal, progress: async (n) => assert.equal(n, 100) });
const result = await simulate(input);
console.log(JSON.stringify(result));
assert.deepEqual(result, {
  trials: 100000,
  stockouts: 49415,
  totalShortfall: 1319085,
});
assert.deepEqual(result, await simulate(input));
assert.equal((await simulate({ ...input, stock: 600 })).stockouts, 0);
assert.throws(() => inventory.input.parse({ ...input, trials: 1000001 }));
await assert.rejects(simulate(input, AbortSignal.abort()));
