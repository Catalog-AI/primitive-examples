import { defineJob } from "@primitivesystemsdev/sdk";
import { forecast, parse } from "./forecast.ts";
export { license as projectForecasterLicense } from "./engine/notice.ts";

export default defineJob({
  name: "project-forecast",
  timeoutSeconds: 180,
  maxAttempts: 1,
  input: { parse },
  async run(input, ctx) {
    const rows = [];
    for (const cap of input.caps) {
      await new Promise<void>(resolve => setImmediate(resolve));
      ctx.signal.throwIfAborted();
      rows.push(forecast(input, cap));
    }
    return { seed: input.seed, trialsPerCap: input.numberOfSimulations, rows };
  },
});
