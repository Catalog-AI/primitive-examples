import { execFile } from "child_process";
import { basename, isAbsolute, join } from "path";
import { promisify } from "util";

const run = promisify(execFile);

export function registerRoutes(Meteor, directory) {
  if (!directory || !isAbsolute(directory) || basename(directory) !== "first-job") {
    throw new Error("Set ROUTE_QUEUE to the absolute path of first-job.");
  }
  // Meteor rewrites module imports. Let Node load the external ESM client.
  const client = join(directory, "..", "route-client.mjs");

  function route(action) {
    return async function (...args) {
      const [count] = args;
      if (args.length !== 1 || (count !== 12 && count !== 16)) {
        throw new Meteor.Error("invalid-route", "Choose 12 or 16 stops.");
      }
      let reply;
      try {
        const { stdout } = await run(process.execPath, [client, String(count), action], {
          env: {}, timeout: 15_000, maxBuffer: 8192,
        });
        reply = JSON.parse(stdout);
      } catch {
        throw new Meteor.Error("unavailable", "Could not confirm the trip. Check the original queue.");
      }
      if (reply.status === "conflict") {
        throw new Meteor.Error("route-changed", "This route changed. Check the queue version.");
      }
      return reply;
    };
  }

  Meteor.methods({
    "routes.plan": route("plan"),
    "routes.check": route("check"),
  });
}
