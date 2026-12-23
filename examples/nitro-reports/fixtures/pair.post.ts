import { defineHandler } from "nitro";
import { runTask } from "nitro/task";

// Only loaded by the test. Calls overlap in the same server, without a timer.
export default defineHandler(async () => {
  const inline = await Promise.all(["east", "west"].map(site => runTask("echo", { payload: { site } })));
  const pickups = await Promise.all([runTask("pickup"), runTask("pickup")]);
  return { inline: inline.map(x => x.result), pickups: pickups.map(x => x.result) };
});
