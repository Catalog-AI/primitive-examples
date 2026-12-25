// Server only. Keep this file beside the generated forecast-worker directory.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Agent, Runner, RunState, setTracingDisabled, tool, Usage, type Model } from "@openai/agents";
import { z } from "zod";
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
   * Called on every lookup, and again before a result is returned. Null denies access.
   */
  resolve(action: "save" | "read"): Promise<ForecastGrant | null>;
};

export function forecastTools({ owner, resolve }: ForecastAccess) {
  if (!owner.trim()) throw new Error("An authenticated owner is required.");

  const handle = createJobHandler({
    async lookup(_request, action) {
      const grant = await resolve(action);
      if (!grant || grant.owner !== owner) return null;
      // SDK approval alone is not enough to save.
      if (action === "save" && grant.saveApproved !== true) return null;
      return { key: grant.key, input: grant.input };
    },
    selectResult(value) {
      if (!value || typeof value !== "object" || !("stockouts" in value) || !("trials" in value)) {
        throw new Error("Missing forecast");
      }
      const { stockouts, trials } = value;
      if (
        typeof trials !== "number" || !Number.isSafeInteger(trials) || trials < 1 || trials > 1_000_000 ||
        typeof stockouts !== "number" || !Number.isSafeInteger(stockouts) || stockouts < 0 || stockouts > trials
      ) {
        throw new Error("Invalid counts");
      }
      return { stockoutPercent: Math.round((10_000 * stockouts) / trials) / 100 };
    },
  });

  // Calls the local handler directly. This URL is never fetched.
  const call = async (method: "GET" | "POST") =>
    (await handle(new Request("https://forecast.invalid/", { method }))).text();

  // Never send error details to the model.
  const errorFunction = () => JSON.stringify({ status: "unknown" });

  return {
    save: tool({
      name: "save_forecast",
      description: "Save the approved forecast once. This never runs it. Check its status after a lost reply.",
      parameters: z.strictObject({}),
      needsApproval: true,
      errorFunction,
      execute: () => call("POST"),
    }),
    check: tool({
      name: "check_forecast",
      description: "Check the saved forecast. Cannot save or run it.",
      parameters: z.strictObject({}),
      errorFunction,
      execute: () => call("GET"),
    }),
  };
}

// Fake local model with a fixed script: call one tool, then stop.
function scriptedModel(toolName: string): Model {
  return {
    async getResponse({ input }) {
      const done = typeof input !== "string" && input.some((item) => item.type === "function_call_result");
      return {
        usage: new Usage(),
        output: [
          done
            ? {
                type: "message",
                role: "assistant",
                status: "completed",
                content: [{ type: "output_text", text: "Done." }],
              }
            : {
                type: "function_call",
                callId: `demo-${toolName}`,
                name: toolName,
                arguments: "{}",
                status: "completed",
              },
        ],
      };
    },
    getStreamedResponse() {
      throw new Error("This demo does not stream.");
    },
  };
}

async function main() {
  const command = process.argv.slice(2).join(" ");
  if (!["save", "save --approve-save", "read"].includes(command)) {
    throw new Error("Use: save, save --approve-save, or read.");
  }
  const approved = command === "save --approve-save";

  const input = Buffer.from('{ "seed": 2026, "stock": 350, "trials": 10000 }\n');
  if (
    process.cwd() !== join(import.meta.dirname, "forecast-worker") ||
    !readFileSync("./sample.json").equals(input)
  ) {
    throw new Error("Run inside the original forecast-worker with the unchanged sample.json.");
  }

  // Synthetic account. A real resolver reads the session and app approval from
  // your server. Here one deliberate CLI flag stands in for both approvals.
  const owner = "demo-owner";
  const makeTools = () => forecastTools({
    owner,
    resolve: async () => ({ owner, key: "route-demo-1", input, saveApproved: approved }),
  });

  setTracingDisabled(true);
  const runner = new Runner({ tracingDisabled: true });

  const saving = command !== "read";
  const makeAgent = () => {
    const tools = makeTools();
    const selected = saving ? tools.save : tools.check;
    return new Agent({
      name: saving ? "Forecast saver" : "Forecast status",
      instructions: "Call your one tool once.",
      model: scriptedModel(selected.name),
      tools: [selected],
    });
  };
  const agent = makeAgent();

  let result = await runner.run(agent, saving ? "Save the forecast." : "Check the forecast.");

  if (saving) {
    const [interruption, ...others] = result.interruptions;
    if (!interruption || others.length) throw new Error("Expected one save approval.");
    if (!approved) {
      console.log(JSON.stringify({ status: "approval_required" }));
      process.exitCode = 1;
      return;
    }
    // In an app, keep this checkpoint on the server and bind it to the
    // authenticated user, pending approval and immutable forecast revision.
    const checkpoint = result.state.toString();
    const resumedAgent = makeAgent();
    const restored = await RunState.fromString<undefined, typeof resumedAgent>(resumedAgent, checkpoint);
    const [pending, ...otherCalls] = restored.getInterruptions();
    if (!pending || otherCalls.length || pending.name !== "save_forecast") {
      throw new Error("Unexpected approval in the checkpoint.");
    }
    restored.approve(pending);
    result = await runner.run(resumedAgent, restored);
  }

  // Report the handler's reply, not the model's text.
  const reply = result.newItems
    .flatMap((item) => (item.type === "tool_call_output_item" ? [item.output] : []))
    .at(-1);
  if (typeof reply !== "string") throw new Error("No tool reply. Check with read before doing anything else.");
  console.log(reply);
  if (!["pending", "succeeded"].includes(JSON.parse(reply).status)) {
    throw new Error("Stop. Keep the original folder and input. Do not save again.");
  }
}

if (import.meta.main) {
  main().catch(() => {
    console.error("Check the command and original files. If a save may have happened, use read.");
    process.exitCode = 1;
  });
}
