import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { assess } from "./model.mjs";

const usage = `Usage: node fit.mjs [--stdin] [--json | --share]
Default: synthetic example.json. Use --stdin for your aggregate profile.
--json includes quantitative details. --share emits only a qualitative decision.
No account or network required.`;
const usd = (micro) => (micro / 1_000_000).toFixed(4) + " USD";

async function profile(useStdin) {
  if (!useStdin)
    return JSON.parse(
      readFileSync(new URL("./example.json", import.meta.url), "utf8"),
    );
  const pieces = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 16384) throw Error("oversized");
    pieces.push(chunk);
  }
  return JSON.parse(Buffer.concat(pieces).toString("utf8"));
}

function format(report, share) {
  const {
    source,
    decision,
    blocked,
    review,
    peak: p,
    bill: b,
    limits,
  } = report;
  const lines = [source, decision];
  if (share && p.repairedPeakSeconds !== null) {
    lines.push(
      "",
      p.repairedPeakSeconds <= p.deadlineSeconds
        ? "The reported peak after repair met the deadline."
        : "The reported peak after repair missed the deadline.",
    );
  }
  if (!share) {
    lines.push(
      "",
      "Check timings with the JIT disabled. Other jobs share this project slot.",
      `Peak floor           ${p.bestSeconds} s in one project for a ${p.deadlineSeconds} s deadline`,
      `Slots for deadline   ${p.minimumSlots ?? "impossible for one run"} (project cap ${limits.projectSlots}, shared cap ${limits.sharedSlots})`,
      `Slots for cadence    ${p.minimumSteadySlots} minimum`,
      `Backlog overflow     ${p.unfinishedLimitOverflow} in an empty project`,
      `Stage for successes  at least ${p.stageForFirstTrySuccess} if all first attempts complete the work`,
      `Last initial start   ${p.lastInitialStart ? p.lastInitialStart.earliestSeconds + " to " + p.lastInitialStart.latestSeconds + " s before extra delays" : "stage the burst first"}`,
      `Repaired peak        ${p.repairedPeakSeconds === null ? "unknown" : p.repairedPeakSeconds + (p.repairedPeakSeconds <= p.deadlineSeconds ? " s (within deadline)" : " s (late)")}`,
      "",
      `Monthly outcomes     ${b.successfulRuns} succeeded, ${b.exhaustedRuns} exhausted, ${b.stoppedEarlyRuns} stopped early`,
      `Modeled monthly bill ${usd(b.monthlyMicroUsd)} if all modeled attempts launch, before credits and taxes`,
      `Included failures    ${usd(b.failedLaunchMicroUsd)} for ${b.failedLaunches} launched failures`,
      `Credit held          ${usd(b.holdPerRunMicroUsd)} per run, ${usd(b.initialHoldMicroUsd)} for ${p.admitted} simultaneous admissions`,
      `Monthly cash delta   ${b.cashDeltaMicroUsd === null ? "no like-for-like comparison" : usd(b.cashDeltaMicroUsd) + " candidate minus avoidable cost"}`,
    );
  }
  if (blocked.length)
    lines.push("", "Reasons to stop", ...blocked.map((item) => "- " + item));
  if (review.length)
    lines.push("", "Open checks", ...review.map((item) => "- " + item));
  lines.push(
    "",
    "Offline estimate only. Keep the original queue and verify actual capacity and recovery.",
  );
  return lines.join("\n");
}

async function main() {
  let options;
  try {
    const flag = { type: "boolean" };
    options = parseArgs({
      options: { stdin: flag, share: flag, json: flag, help: flag },
    }).values;
    if (options.share && options.json) throw Error();
  } catch {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  if (options.help) return console.log(usage);
  let input;
  try {
    input = await profile(options.stdin);
  } catch {
    console.error(
      "Expected a single JSON profile up to 16 KiB. Start with example.json or grouped.json.",
    );
    process.exitCode = 2;
    return;
  }
  try {
    const source = !options.stdin
      ? "Synthetic example"
      : Array.isArray(input?.month?.groups)
        ? "Grouped launch durations"
        : "Supplied scenario";
    const report = { source, ...assess(input) };
    console.log(
      options.json
        ? JSON.stringify(report, null, 2)
        : format(report, options.share),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

await main();
