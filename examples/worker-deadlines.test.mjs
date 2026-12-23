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

test("indivisible jobs raise the slot bound however they are grouped", () => {
  assert.deepEqual(checkDeadlines(["3x60@100"]), {
    checkpoints: [{ deadline: 100, work: 180, slackOnOneSlot: -80 }],
    firstMissAtSeconds: 100, slotLowerBound: 3, decision: "one-slot-misses",
  });
  // Two jobs fit per slot by 170 seconds, so seven jobs need four slots.
  const merged = checkDeadlines(["1x60@100", "6x60@170"]);
  assert.equal(merged.slotLowerBound, 4);
  assert.deepEqual(checkDeadlines(["2x60@170", "1x60@100", "4x60@170"]), merged);
  // A slightly longer job still cannot share a slot.
  assert.equal(checkDeadlines(["2x60@100", "1x61@100"]).slotLowerBound, 3);
  assert.equal(checkDeadlines(["999999x60@100"]).slotLowerBound, 999999);
  assert.equal(checkDeadlines(Array(64).fill("999999x500000@999999")).slotLowerBound, 63999936);
});

test("the slot bound is exact for equal runtimes and never too high for mixed ones", () => {
  // Try every remaining job on every slot in every order.
  const fits = (jobs, slots) => !jobs.length || jobs.some(([seconds, deadline], i) =>
    slots.some((busy, k) => busy + seconds <= deadline &&
      fits(jobs.toSpliced(i, 1), slots.with(k, busy + seconds))));
  const kinds = [];
  for (let seconds = 1; seconds <= 3; seconds++)
    for (let deadline = seconds; deadline <= 6; deadline++) kinds.push([seconds, deadline]);

  // Visit every combination of one to four jobs once.
  function check(jobs, from) {
    if (jobs.length) {
      let needed = 1;
      while (!fits(jobs, Array(needed).fill(0))) needed++;
      const groups = jobs.map(([seconds, deadline]) => `1x${seconds}@${deadline}`);
      const bound = checkDeadlines(groups).slotLowerBound;
      if (jobs.every(([seconds]) => seconds === jobs[0][0]))
        assert.equal(bound, needed, groups.join(" "));
      else assert.ok(bound >= 1 && bound <= needed, groups.join(" "));
    }
    if (jobs.length < 4)
      for (let i = from; i < kinds.length; i++) check([...jobs, kinds[i]], i);
  }
  check([], 0);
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
