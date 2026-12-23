// One burst, all results needed, all work available now. No files, API or credentials.
// Each result occupies one slot for the specified seconds. No startup, queue or delivery time.
export function checkDeadlines(groups) {
  if (!Array.isArray(groups) || !groups.length || groups.length > 64)
    throw new Error("Expected 1 to 64 groups");
  const due = new Map();
  const parsed = [];
  let tooLong = false;
  for (const group of groups) {
    // Up to 64 * 999999 * 999999 seconds, still an exact JavaScript integer.
    const match = typeof group === "string" &&
      /^([1-9]\d{0,5})x([1-9]\d{0,5})@([1-9]\d{0,5})$/.exec(group);
    if (!match) throw new Error("Expected count x seconds @ deadline with no spaces");
    const [count, seconds, deadline] = match.slice(1).map(Number);
    due.set(deadline, (due.get(deadline) ?? 0) + count * seconds);
    parsed.push({ count, seconds, deadline });
    if (seconds > deadline) tooLong = true;
  }

  let work = 0;
  let slotFloor = 1;
  const checkpoints = [];
  for (const deadline of [...due.keys()].sort((a, b) => a - b)) {
    work += due.get(deadline);
    // Every schedule must finish at least this much work by this deadline.
    slotFloor = Math.max(slotFloor, Math.ceil(work / deadline));
    // Jobs cannot be split, so count how many this long or longer fit in one slot.
    const dueByNow = parsed.filter(group => group.deadline <= deadline);
    for (const { seconds } of dueByNow) {
      if (seconds > deadline) continue; // This case already yields a null bound.
      const jobs = dueByNow.reduce((sum, group) =>
        sum + (group.seconds >= seconds ? group.count : 0), 0);
      slotFloor = Math.max(slotFloor, Math.ceil(jobs / Math.floor(deadline / seconds)));
    }
    checkpoints.push({ deadline, work, slackOnOneSlot: deadline - work });
  }
  const firstMiss = checkpoints.find(c => c.slackOnOneSlot < 0);
  return {
    checkpoints,
    firstMissAtSeconds: firstMiss?.deadline ?? null,
    slotLowerBound: tooLong ? null : slotFloor,
    decision: tooLong ? "shorten-or-split-a-job"
      : firstMiss ? "one-slot-misses" : "measure-end-to-end",
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  try {
    const groups = args.length ? args : ["2x90@150", "4x90@600"];
    console.log(JSON.stringify({
      model: "All jobs ready now. Seconds of work only. A slot lower bound is no delivery guarantee.",
      ...checkDeadlines(groups),
    }, null, 2));
  } catch {
    console.error("Use 1–64 groups like 2x90@150 (jobs x seconds each @ seconds until due). Use positive integers up to 999999.");
    process.exitCode = 2;
  }
}
