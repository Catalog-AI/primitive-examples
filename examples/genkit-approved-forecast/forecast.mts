// Server only. Keep this file beside the generated forecast-worker directory.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// Tool interrupts and restarts use Genkit's beta entry point.
import { genkit, z, type MessageData } from "genkit/beta";
import { createJobHandler, type ApprovedJob } from "./forecast-worker/first-job/route.mjs";

export type ForecastGrant = ApprovedJob & {
  /** Owner from the current authenticated session, never from the model. */
  owner: string;
  /** The app's own current approval for this owner and immutable revision. */
  saveApproved: boolean;
};

export type ForecastAccess = {
  /** Authenticated owner who started this run. */
  owner: string;
  /**
   * Recheck the session and load the server-chosen revision's key and exact bytes.
   * Called before approval, on every lookup, and before a result is returned.
   * Do not cache. Null denies access.
   */
  resolve(action: "save" | "read"): Promise<ForecastGrant | null>;
};

const noInput = z.strictObject({});
const approvalSchema = z.strictObject({ approvalId: z.string().uuid() });

/** The route's own statuses, so every integration reads saved work the same way. */
export const forecastOutput = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("pending") }),
  z.strictObject({
    status: z.literal("succeeded"),
    result: z.strictObject({ stockoutPercent: z.number().min(0).max(100) }),
  }),
  z.strictObject({ status: z.literal("not_found") }),
  z.strictObject({ status: z.literal("conflict") }),
  z.strictObject({ status: z.literal("unknown") }),
]);
export type ForecastOutput = z.infer<typeof forecastOutput>;

const workerResult = z.object({
  trials: z.number().int().min(1).max(1_000_000),
  stockouts: z.number().int().min(0),
}).refine(({ trials, stockouts }) => stockouts <= trials);

/**
 * Create one per authenticated run. Genkit registers tools by name on its instance,
 * so sharing an instance could mix up users. Each one attempts at most one save.
 */
export function createForecast({ owner, resolve }: ForecastAccess) {
  if (typeof owner !== "string" || !owner.trim()) throw new Error("An authenticated owner is required.");
  // Dev mode starts a local server. A telemetry server would receive traces.
  if (process.env.GENKIT_ENV === "dev" || process.env.GENKIT_TELEMETRY_SERVER) {
    throw new Error("Unset GENKIT_ENV and GENKIT_TELEMETRY_SERVER.");
  }
  const ai = genkit({});

  // What the person was asked to approve. The key and bytes never enter messages.
  let pending: { approvalId: string; key: string; bytes: Buffer } | undefined;
  let saving: typeof pending;

  async function current(action: "save" | "read") {
    const grant = await resolve(action);
    return grant && grant.owner === owner ? grant : null;
  }

  const handle = createJobHandler({
    async lookup(_request, action) {
      const grant = await current(action);
      if (!grant) return null;
      if (action === "save") {
        // Resuming the tool is not enough. The app must approve this exact revision.
        if (grant.saveApproved !== true || !saving) return null;
        if (grant.key !== saving.key || !saving.bytes.equals(grant.input)) return null;
      }
      return { key: grant.key, input: grant.input };
    },
    selectResult(value) {
      const { trials, stockouts } = workerResult.parse(value);
      return { stockoutPercent: Math.round((10_000 * stockouts) / trials) / 100 };
    },
  });

  // Calls the local handler once. This URL is never fetched.
  async function call(method: "GET" | "POST"): Promise<ForecastOutput> {
    try {
      const response = await handle(new Request("https://forecast.invalid/", { method }));
      return forecastOutput.parse(await response.json());
    } catch {
      // Error details may be private. Do not pass them to the model.
      return { status: "unknown" };
    }
  }

  async function prepareApproval() {
    const approvalId = randomUUID();
    pending = undefined;
    try {
      const grant = await current("read");
      if (grant) pending = { approvalId, key: grant.key, bytes: Buffer.from(grant.input) };
    } catch {
      // Without a pending revision, a later restart cannot save.
    }
    return { approvalId };
  }

  const save = ai.defineTool(
    {
      name: "save_forecast",
      description: "Save the approved forecast once. This never runs it. Check its status after a lost reply.",
      inputSchema: noInput,
      outputSchema: forecastOutput,
    },
    async (_input, { interrupt, resumed }): Promise<ForecastOutput> => {
      if (!resumed) return interrupt(await prepareApproval());

      if (saving) return { status: "unknown" }; // Already attempted. Use check.
      const approval = approvalSchema.safeParse(resumed);
      if (!pending || !approval.success || approval.data.approvalId !== pending.approvalId) {
        return { status: "not_found" };
      }
      saving = pending; // Set before any await, so a second restart cannot save.
      return call("POST");
    },
  );

  const check = ai.defineTool(
    {
      name: "check_forecast",
      description: "Check the saved forecast. Cannot save or run it.",
      inputSchema: noInput,
      outputSchema: forecastOutput,
    },
    async () => call("GET"),
  );

  return { ai, save, check };
}

// Fake local model with a fixed script: call one tool, then stop.
function scriptedModel(ai: ReturnType<typeof genkit>, toolName: string) {
  return ai.defineModel(
    { name: `local/${toolName}`, supports: { multiturn: true, tools: true } },
    async ({ messages }) => ({
      finishReason: "stop",
      message: {
        role: "model",
        content: [messages.at(-1)?.role === "tool"
          ? { text: "Done." }
          : { toolRequest: { name: toolName, ref: `demo-${toolName}`, input: {} } }],
      },
    }),
  );
}

// Read the tool's reply, not the model's text.
function toolReply(messages: MessageData[], toolName: string): ForecastOutput {
  const [reply, ...others] = messages
    .filter((message) => message.role === "tool")
    .flatMap((message) => message.content.flatMap((part) => (part.toolResponse ? [part.toolResponse] : [])));
  if (!reply || others.length || reply.name !== toolName) throw new Error("Expected one tool reply.");
  return forecastOutput.parse(reply.output);
}

const isSaved = ({ status }: ForecastOutput) => status === "pending" || status === "succeeded";

function report(reply: ForecastOutput) {
  console.log(JSON.stringify(reply));
  if (isSaved(reply)) return;
  console.error("Stop. Keep the original folder and input. Check the saved job before any new request.");
  process.exitCode = 1;
}

async function main() {
  const mode = process.argv.length === 3 ? process.argv[2] : "";
  const known = ["request", "approve", "decline", "check", "drop-reply"].includes(mode);
  if (!known) throw new Error("Unknown mode.");

  const input = Buffer.from('{ "seed": 2026, "stock": 350, "trials": 10000 }\n');
  const inWorker = process.cwd() === join(import.meta.dirname, "forecast-worker");
  if (!inWorker || !readFileSync("./sample.json").equals(input)) throw new Error("Wrong folder or changed sample.");

  // Synthetic account. A real resolver reads the session and stored approval
  // from your server. Here the CLI mode stands in for a person's decision.
  const owner = "demo-owner";
  let saveApproved = false;
  const { ai, save, check } = createForecast({
    owner,
    resolve: async () => ({ owner, key: "route-demo-1", input, saveApproved }),
  });

  if (mode === "check") {
    const model = scriptedModel(ai, "check_forecast");
    const checked = await ai.generate({ model, tools: [check], prompt: "Check the forecast." });
    return report(toolReply(checked.messages, "check_forecast"));
  }

  const model = scriptedModel(ai, "save_forecast");
  const paused = await ai.generate({ model, tools: [save], prompt: "Save the forecast." });
  const [interrupt, ...others] = paused.interrupts;
  if (!interrupt || others.length || interrupt.toolRequest.name !== "save_forecast") {
    throw new Error("Expected one save approval.");
  }
  const approval = approvalSchema.parse(interrupt.metadata?.interrupt);
  console.error("Sample forecast for 350 units, 10,000 trials, seed 2026. Saving queues it for a separate worker.");

  saveApproved = mode === "approve" || mode === "drop-reply";
  if (!saveApproved) {
    console.log(JSON.stringify({ status: mode === "decline" ? "declined" : "approval_required" }));
    return;
  }

  console.error("Approved one save for the sample forecast.");
  const resume = { restart: [save.restart(interrupt, approval)] };
  const resumed = await ai.generate({ model, tools: [save], messages: paused.messages, resume });
  const reply = toolReply(resumed.messages, "save_forecast");
  if (mode !== "drop-reply" || !isSaved(reply)) return report(reply);
  console.error("Simulated lost reply. Check the saved job before doing anything else.");
  report({ status: "unknown" });
}

if (import.meta.main) {
  main().catch(() => {
    console.error("Inside forecast-worker with its original sample.json, choose one command.");
    console.error("request, approve, decline, check, drop-reply. Unset GENKIT_ENV and GENKIT_TELEMETRY_SERVER.");
    console.error("If a save may have happened, use check. Do not save again.");
    process.exitCode = 1;
  });
}
