// Portable hosted job entry. The SDK's defineJob returns its argument, and the
// runner treats errors with `permanent: true` as permanent, so this plain
// object needs no SDK import and runs offline in tests. No network, no
// provider-side effects: it only returns the computed JSON.

import type { JobContext } from "@primitivesystemsdev/sdk";
import { parseHostedInput, allocate } from "./allocation.mjs";

export default {
  name: "plan-allocation",
  input: { parse: parseHostedInput },
  maxAttempts: 2,
  timeoutSeconds: 600,
  async run(input: ReturnType<typeof parseHostedInput>, ctx: JobContext) {
    ctx.signal.throwIfAborted();
    await ctx.progress(1, "Allocating");
    const output = allocate(input, { signal: ctx.signal });
    await ctx.progress(100, "Complete");
    return output;
  },
};
