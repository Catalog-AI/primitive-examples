import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { checkDeadlines } from "./worker-deadlines.mjs";

test("the Claude Code example misses an early promise even though the total fits", () => {
  const guide = readFileSync(new URL("../docs/plugins.md", import.meta.url), "utf8");
  const command = guide.match(/^node examples\/worker-deadlines\.mjs (.+)$/m);
  const groups = command[1].split(" ");
  assert.deepEqual(checkDeadlines(groups), {
    checkpoints: [
      { deadline: 150, work: 180, slackOnOneSlot: -30 },
      { deadline: 600, work: 540, slackOnOneSlot: 60 },
    ],
    firstMissAtSeconds: 150, slotLowerBound: 2, decision: "one-slot-misses",
  });
  assert.deepEqual(checkDeadlines(["4x90@600", "1x90@150", "1x90@150"]), checkDeadlines(groups));
});

test("use work time, not a billing floor, and distinguish jobs no extra slot can fix", () => {
  assert.equal(checkDeadlines(["3x20@60"]).decision, "measure-end-to-end");
  assert.equal(checkDeadlines(["2x60@119"]).slotLowerBound, 2);
  const long = checkDeadlines(["1x121@120", "5x10@200"]);
  assert.equal(long.decision, "shorten-or-split-a-job");
  assert.equal(long.slotLowerBound, null);
  for (const bad of [[], ["0x1@1"], ["2x1@0"], ["1x1.5@3"], ["1x1@2\n"], [1],
      ["1000000x1@2"], Array(65).fill("1x1@1")]) assert.throws(() => checkDeadlines(bad));
});

test("one-slot decision matches every execution order on small bursts", () => {
  function canFinish(jobs, elapsed = 0) {
    return !jobs.length || jobs.some(([seconds, deadline], i) =>
      elapsed + seconds <= deadline && canFinish(jobs.toSpliced(i, 1), elapsed + seconds));
  }
  const cases = [[1, 1], [1, 3], [1, 5], [2, 3], [2, 5], [3, 2]];
  for (const a of cases) for (const b of cases) for (const c of cases) for (const d of cases) {
    const jobs = [a, b, c, d];
    const result = checkDeadlines(jobs.map(([s, due]) => `1x${s}@${due}`));
    assert.equal(result.firstMissAtSeconds === null, canFinish(jobs));
  }
});

test("the published invocation selects the bundled planning skill", () => {
  const text = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const { name } = JSON.parse(text("plugins/primitive-systems/.claude-plugin/plugin.json"));
  const skill = text("plugins/primitive-systems/skills/primitive-background-jobs/SKILL.md");
  const command = "/" + name + ":" + skill.match(/^name: ([^\n]+)$/m)[1];
  for (const file of ["docs/plugins.md", "plugins/primitive-systems/README.md"])
    assert.ok(text(file).includes(command));
  assert.match(skill, /At 150 seconds, one slot is 30 seconds short/);
  assert.match(skill, /If asked to work offline, skip every tool call/);
});
