import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { ChatInputCommandInteraction, Client, InteractionResponseType, MessageFlags } from "discord.js";

import { forecast } from "./standings.ts";

test("each of two tied teams can win once and share first once", () => {
  assert.equal(forecast([{ team: "A", points: 0 }, { team: "B", points: 0 }]),
    "team,sole_first,shared_first,total_scenarios\nA,1,1,3\nB,1,1,3\n");
});

let serial = 0;

// Exercise discord.js interaction and file serialization. Replace the two REST calls only.
async function issue(handler, action, code, { user = "201", guild = "301", app = "401", limit = 10000, failAt } = {}) {
  const client = new Client({ intents: [] });
  const token = "offline-" + (++serial);
  // Each invocation uses a fresh interaction, well past the previous token's lifetime.
  const timestamp = Date.UTC(2026, 0, 1) + serial * 3_600_000;
  const id = ((BigInt(timestamp) - 1420070400000n) << 22n).toString();
  let packet;
  try {
    const event = new ChatInputCommandInteraction(client, {
      id, token, type: 2, version: 1, application_id: app,
      guild_id: guild, member: { user: { id: user, username: "fixture" } },
      authorizing_integration_owners: { 0: guild }, entitlements: [], attachment_size_limit: limit,
      data: { type: 1, id: "501", name: "standings", options: [
        { type: 1, name: action, options: code ? [{ type: 3, name: "code", value: code }] : [] },
      ] },
    });
    assert.equal(event.createdTimestamp, timestamp);
    client.rest.post = async (route, { body }) => {
      assert.ok(route.endsWith("/" + token + "/callback"));
      assert.equal(body.type, InteractionResponseType.DeferredChannelMessageWithSource);
      assert.equal(body.data.flags, MessageFlags.Ephemeral);
      if (failAt === "defer") throw new Error("Could not defer");
    };
    client.rest.patch = async (route, { body, files }) => {
      assert.ok(decodeURIComponent(route).endsWith("/" + token + "/messages/@original"));
      assert.ok(event.deferred && event.ephemeral);
      if (failAt === "edit") throw new Error("Lost the reply");
      packet = { content: body.content, files };
      return { id: "602", type: 0, channel_id: "601", content: body.content ?? "", attachments: [] };
    };
    await handler(event);
    assert.ok(event.replied);
    return packet;
  } finally {
    await client.destroy();
  }
}

test("a fresh command retrieves one report after the first reply is lost", async t => {
  const dir = mkdtempSync(join(import.meta.dirname, ".test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "first-job"));
  for (const file of ["report.mjs", "standings.ts", "first-job/client.mjs", "first-job/worker.mjs",
    "first-job/job.json", "first-job/check-job-input.mjs"]) {
    copyFileSync(join(import.meta.dirname, file), join(dir, file));
  }
  const { command, onStandings } = await import(pathToFileURL(join(dir, "report.mjs")));
  assert.deepEqual(command.toJSON().options.map(o => o.name), ["queue", "download"]);
  const worker = action => JSON.parse(execFileSync(process.execPath, ["first-job/worker.mjs", action],
    { cwd: dir, env: {}, timeout: 30000 }));

  await assert.rejects(issue(onStandings, "queue", null, { failAt: "defer" }), /Could not defer/);
  assert.equal(worker("pending").ids.length, 0);
  await assert.rejects(issue(onStandings, "queue", null, { failAt: "edit" }), /Lost the reply/);
  assert.equal(worker("pending").ids.length, 1);
  const saved = await issue(onStandings, "queue");
  const code = saved.content.match(/[0-9a-f]{64}/)[0];
  const download = options => issue(onStandings, "download", code, options);
  assert.match((await download()).content, /Still queued/);
  assert.equal(worker("work-next").status, "succeeded");

  for (const other of [{ user: "202" }, { guild: "302" }, { app: "402" }]) {
    const reply = await download(other);
    assert.match(reply.content, /unavailable/);
    assert.equal(reply.files.length, 0);
  }
  const tooLarge = await download({ limit: 100 });
  assert.match(tooLarge.content, /upload limit/);
  assert.equal(tooLarge.files.length, 0);
  const report = await download();
  assert.equal(report.files.length, 1);
  const [file] = report.files;
  assert.equal(file.name, "standings.csv");
  assert.equal(file.data.length, 214);
  assert.equal(hash("sha256", file.data), "e44fff5f5bec42103b174b978e21eca5add6f2a0b3d4c0034e3817dd326081e1");
  assert.match((await issue(onStandings, "queue")).content, /Report ready/);
  assert.equal(worker("work-next").status, "idle");
  t.diagnostic(file.data.toString("utf8").trimEnd());
});
