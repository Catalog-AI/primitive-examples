import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { checkJobInput } from "../../examples/check-job-input.mjs";
import { choose } from "../../examples/worker-planner/placement.mjs";

const sample = "primitive-input.example.json";
const unavailable = {
  content: `Use a regular ${sample} in this project with synthetic data. Avoid links and finish saving before checking.`,
};

async function checkFile(path) {
  // Reject special files before opening. Recheck the actual descriptor after open.
  const before = await lstat(path);
  if (!before.isFile() || before.nlink !== 1) return unavailable;
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const file = await handle.stat();
    if (
      !file.isFile() || file.nlink !== 1 ||
      file.dev !== before.dev || file.ino !== before.ino
    )
      return unavailable;

    // Read at most one byte over the CLI limit, even if the file grows.
    const bytes = Buffer.alloc(256 * 1024 + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    const after = await handle.stat();
    if (
      file.size !== after.size || file.mtimeMs !== after.mtimeMs ||
      used !== Math.min(bytes.length, file.size)
    ) return unavailable;
    return { content: JSON.stringify(checkJobInput(bytes.subarray(0, used))) };
  } finally {
    await handle.close();
  }
}

const flag = (description) => ({ type: "boolean", description });
const label = (values, description) => ({ type: "string", enum: values, description });
const facts = {
  mayRunInRequest: flag("True if the job finishes well inside the request budget and is safe to stop with the request."),
  existingQueueMeetsDeadline: flag("True if a queue already in use meets the deadline. False if there is none."),
  mayRunInBrowser: flag("True if the code and data are both safe to send to the user, the work is browser-compatible and it may stop with the tab."),
  sharedPrivateDisk: flag("True only if the app and worker run on the same machine and can both write to the same private directory on persistent local disk."),
  calculation: label(["standalone_typescript", "other"], "standalone_typescript means self-contained with JSON input and output, and no network, filesystem, native dependencies or side effects."),
  jobSize: label(["small", "large", "unknown"], "small means a serialized request of at most 256 KiB including wrappers, a result of at most 64 KiB and comfortably under one hour per attempt."),
  data: label(["non_sensitive", "sensitive", "unknown"], "Sensitivity of the job's data. Send only this label, never the data."),
};

// Uses only the stated facts. No project, host or network access.
const chooseWorker = {
  name: "primitive_choose_worker",
  description: "Choose where a slow export or similar job should run. It may not need a queue. Returns a path, reason, next check and guide. Ask the user about unclear facts instead of guessing. It runs no jobs and grants no permission.",
  input: {
    type: "object",
    properties: facts,
    required: Object.keys(facts),
    additionalProperties: false,
  },
  options: { codemode: false },
  async execute(input, call) {
    call.signal.throwIfAborted();
    try {
      return { content: JSON.stringify(choose(input)) };
    } catch (error) {
      // choose throws one fixed message that never includes the input.
      return { content: error.message };
    }
  },
};

// OpenCode V2 server plugin. Registration does not open the sample.
export default {
  id: "primitive-job-input",
  async setup(ctx) {
    const registration = await ctx.tool.transform((editor) => {
      editor.add({
        name: "primitive_check_job_input",
        description: "Check the synthetic primitive-input.example.json in the plugin's project for JSON changes before a Primitive CLI run. No submission or schema validation.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { codemode: false },
        async execute(input, call) {
          if (
            !input || typeof input !== "object" ||
            Array.isArray(input) || Object.keys(input).length
          )
            return { content: "This check takes no arguments." };
          const { directory, workspaceID } = ctx.location;
          if (
            workspaceID || !["darwin", "linux"].includes(process.platform) ||
            !constants.O_NOFOLLOW || !constants.O_NONBLOCK || !isAbsolute(directory)
          )
            return { content: "Use this check in a local macOS or Linux project." };
          // A server plugin can see calls from more than one location.
          const session = await ctx.session
            .get({ sessionID: call.sessionID })
            .catch(() => null);
          if (session?.location?.directory !== directory)
            return { content: "Open the session in the plugin's local project first." };
          await ctx.permission.assert({
            sessionID: call.sessionID,
            agent: call.agent,
            source: { type: "tool", messageID: call.messageID, id: call.id },
            action: "read",
            resources: [sample],
          });
          call.signal.throwIfAborted();
          // Never return filesystem errors containing local paths.
          const result = await checkFile(join(directory, sample))
            .catch(() => unavailable);
          call.signal.throwIfAborted();
          return result;
        },
      });
      editor.add(chooseWorker);
    });
    return () => registration.dispose();
  },
};
