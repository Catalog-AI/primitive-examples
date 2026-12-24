import { advanceSchedule } from "./daily-inventory.mjs";

function stateOf(report) {
  if (!report) return "unavailable";
  if (report.csv) return "ready";
  const open = report.days.find((d) => d.state !== "succeeded")?.state;
  if (["approved", "waiting", "busy"].includes(open)) return "pending";
  // Another run cannot fix a missing approval, a failed or expired day,
  // or a range that spans two models or projects.
  return open === "missing" ? "missing" : "review";
}

// Server-only. In a scheduled command:
//   const { state, exitCode } = await runOnce(loadInputs);
//   console.log(state);
//   process.exitCode = exitCode;
// loadInputs returns { sql, jobs, who, from, through, close } from trusted
// server code. If it throws, it must first release anything it opened.
// close releases the database client so the process can exit.
export async function runOnce(loadInputs, { advance = advanceSchedule } = {}) {
  let inputs;
  let state = "unconfirmed";
  try {
    inputs = await loadInputs();
    const { sql, jobs, who, from, through } = inputs;
    state = stateOf(await advance(sql, jobs, who, from, through));
  } catch {
    // The provider may have accepted a run. A later invocation reuses its key.
  }
  try {
    await inputs?.close();
  } catch {
    // Keep a state that already needs action.
    if (state === "ready" || state === "pending") state = "close_failed";
  }
  return { state, exitCode: state === "ready" || state === "pending" ? 0 : 1 };
}
