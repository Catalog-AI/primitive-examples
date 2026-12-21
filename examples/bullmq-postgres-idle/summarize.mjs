import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// PostgreSQL logs every statement in eleven synthetic databases. Read only
// timestamped server records. SQL can span more than one line.
const names = [
  "empty",
  "original",
  "future",
  "longwait",
  "slowscan",
  "ondemand",
  "normalclaim",
  "slowclaim",
  "scheduled",
  "timedscheduled",
  "coldscheduled",
];
const events = [],
  queries = [];
for (const line of readFileSync(0, "utf8").split("\n")) {
  if (line.startsWith("EVENT|")) events.push(JSON.parse(line.slice(6)));
  if (!line.startsWith("STAT|")) continue;
  const [, date, name, , message] = line.split("|");
  if (!names.includes(name)) continue;
  assert.match(
    message,
    /^LOG:\s+(?:execute [^:]+|statement):/,
    "Unexpected PostgreSQL record",
  );
  const at = Date.parse(date.replace(" ", "T").replace(" UTC", "Z"));
  assert(Number.isFinite(at));
  queries.push({
    name,
    at,
    scan: message.includes("Two-phase stalled-job recovery"),
    add: message.includes("Insert a single job"),
    finish: message.includes("Finish an active job successfully"),
  });
}
const settings = events[0];
assert.equal(settings?.type, "study");
assert.equal(events.at(-1)?.type, "done");
const full = settings.name === "full";
assert.equal(settings.idleMs, full ? 335000 : 13500);
const rows = [];
for (const name of names) {
  const eventsFor = events.filter((e) => e.name === name);
  function single(type) {
    const matches = eventsFor.filter((e) => e.type === type);
    assert.equal(matches.length, 1, name + " " + type);
    return matches[0];
  }
  const started = single("started"),
    done = single("completed");
  assert.equal(started.job, "now");
  assert.equal(started.id, done.id);
  assert.equal(done.result, 42);
  assert.ok(started.at <= done.at);
  const sql = queries.filter((e) => e.name === name);
  // Require evidence on both sides so silent logging cannot look like an idle database.
  assert(
    sql.some((x) => x.add) && sql.some((x) => x.finish),
    name + ": incomplete SQL log",
  );
  const row = { name, result: done.result };
  rows.push(row);
  if (name.endsWith("claim")) {
    const claim = single("claimed"),
      stalled = single("stalled");
    assert.equal(claim.id, started.id);
    assert.equal(stalled.id, started.id);
    assert.ok(claim.at < stalled.at && stalled.at <= started.at);
    row.claimToRestartMs = started.at - claim.at;
    continue;
  }
  if (name.endsWith("scheduled")) {
    const waiting = single("waiting");
    row.startMinusDueMs = started.at - waiting.due;
    if (name !== "scheduled") row.requestedWakeOffsetMs = waiting.wakeLate;
  }
  if (name === "scheduled") continue;
  const from = single("idle-start").at,
    to = single("idle-stop").at;
  // The one-shot timer is relative to enqueue. Opening and closing the producer
  // takes part of that interval. Never assume that the full delay was quiet.
  if (name.endsWith("scheduled")) {
    assert(to > from && to >= single("waiting").due - 5);
  } else assert(to - from >= settings.idleMs - 5);
  assert(started.at >= to);
  const inWindow = sql.filter((s) => s.at >= from && s.at < to);
  const times = [from, ...inWindow.map((s) => s.at).sort((a, b) => a - b), to];
  const gaps = times.slice(1).map((time, i) => time - times[i]);
  row.windowMs = to - from;
  row.statements = inWindow.length;
  row.recoveryChecks = inWindow.filter((s) => s.scan).length;
  row.longestQuietMs = Math.max(...gaps);
  row.resumeToStartMs = started.at - to;
}
if (full) {
  // Check that both the active and quiet controls ran.
  assert(rows.find((r) => r.name === "future").recoveryChecks > 0);
  for (const name of ["ondemand", "timedscheduled", "coldscheduled"])
    assert.equal(rows.find((r) => r.name === name).statements, 0);
}
console.log(
  JSON.stringify(
    {
      mode: settings.name,
      node: settings.node,
      postgres: settings.server,
      rows,
    },
    null,
    2,
  ),
);
