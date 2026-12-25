import { MCPClient } from "@mastra/mcp";
import { z } from "zod";

// Only the public documentation server. These numbers are hypothetical.
const client = new MCPClient({
  servers: {
    primitive: {
      url: new URL("https://primitivesystems.dev/mcp"),
      connectTimeout: 10_000,
      timeout: 15_000,
    },
  },
});

try {
  const tools = await client.listTools();
  const limits = tools.primitive_job_limits;
  const estimate = tools.primitive_estimate_job;
  if (!limits?.execute || !estimate?.execute)
    throw new Error("The documentation tools are unavailable.");

  // Print only the fields needed to decide where the calculation belongs.
  const runtime = z.object({
    internet: z.boolean(),
    nativeDependencies: z.boolean(),
    limits: z.object({
      inputBytes: z.int().positive(),
      timeoutSeconds: z.int().positive(),
      projectConcurrency: z.int().positive(),
    }),
  }).parse(await limits.execute({}));

  const example = { timeoutSeconds: 120, maxAttempts: 2, attemptSeconds: [1] };
  const quote = z.object({
    currency: z.literal("USD"),
    reservedSecondsPerRun: z.int().nonnegative(),
    holdUsdPerRun: z.number().nonnegative(),
    billedSecondsPerRun: z.int().nonnegative(),
    chargeUsdPerRun: z.number().nonnegative(),
  }).parse(await estimate.execute(example));

  console.log(JSON.stringify({ runtime, example, quote }, null, 2));
} finally {
  await client.disconnect();
}
