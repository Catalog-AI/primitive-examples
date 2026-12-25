import { toolDefinition } from "@tanstack/ai";
import { z } from "zod";
import { createJobHandler } from "./forecast-worker/first-job/route.mjs";

export type CurrentForecast = {
  /** Owner from the current session, never from the model or message history. */
  readonly owner: string;
  /** Unique key your server issued for this owner and immutable revision. */
  readonly key: string;
  /** The exact stored JSON bytes. Do not parse and serialize them again. */
  readonly input: Uint8Array;
  /** Your app's stored approval for this owner and revision, not the chat's answer. */
  readonly saveApproved: boolean;
};

/**
 * Close over one authenticated chat request and one server-selected revision.
 * Called again before a result is returned, so check the session and record
 * each time without caching. Check CSRF for "save". Return null to deny access.
 */
export type ResolveForecast = (action: "save" | "read") => Promise<CurrentForecast | null>;

const noInput = z.strictObject({});
const stockoutPercent = z.number().min(0).max(100);

export const forecastOutput = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("pending") }),
  z.strictObject({ status: z.literal("succeeded"), stockoutPercent }),
  z.strictObject({ status: z.literal("not_available") }),
  z.strictObject({ status: z.literal("unknown") }),
]);
export type ForecastOutput = z.infer<typeof forecastOutput>;

const finishedReply = z.strictObject({
  status: z.literal("succeeded"),
  result: z.strictObject({ stockoutPercent }),
});

const workerResult = z.object({
  trials: z.number().int().min(1).max(1_000_000),
  stockouts: z.number().int().min(0),
}).refine(({ trials, stockouts }) => stockouts <= trials);

/** Create these inside each chat request. Never share them between users. */
export function createForecastTools(resolve: ResolveForecast) {
  let owner: string | undefined;

  const handle = createJobHandler({
    async lookup(_request, action) {
      const record = await resolve(action);
      if (!record?.owner.trim()) return null;
      if (owner !== undefined && owner !== record.owner) return null;
      if (action === "save" && record.saveApproved !== true) return null;
      owner = record.owner;
      return { key: record.key, input: record.input };
    },
    selectResult(value) {
      const { trials, stockouts } = workerResult.parse(value);
      return { stockoutPercent: Math.round(10_000 * stockouts / trials) / 100 };
    },
  });

  // One handler call per tool call. This never retries or runs the forecast.
  async function run(method: "GET" | "POST", input: unknown): Promise<ForecastOutput> {
    // Direct calls can skip the SDK's validation, so check here too.
    if (!noInput.safeParse(input).success) return { status: "not_available" };
    try {
      const response = await handle(new Request("https://forecast.invalid/", { method }));
      if (response.status === 202) return { status: "pending" };
      if (response.status === 404) return { status: "not_available" };
      if (response.status === 200) {
        const { result } = finishedReply.parse(await response.json());
        return { status: "succeeded", stockoutPercent: result.stockoutPercent };
      }
    } catch {
      // Error details may be private. Do not pass them to chat.
    }
    return { status: "unknown" };
  }

  const save = toolDefinition({
    name: "save_forecast",
    description:
      "Save the stockout forecast already approved in the app. This does not run it. " +
      "Pending means saved but not finished. If the result is unknown, do not call this again. " +
      "Use get_forecast_status.",
    inputSchema: noInput,
    outputSchema: forecastOutput,
    needsApproval: true,
  }).server(async (input) => run("POST", input));

  const status = toolDefinition({
    name: "get_forecast_status",
    description:
      "Check the saved stockout forecast once. This never saves or runs a forecast. " +
      "If it is pending, tell the user they can check later.",
    inputSchema: noInput,
    outputSchema: forecastOutput,
  }).server(async (input) => run("GET", input));

  return { save, status };
}
