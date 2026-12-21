// Real published SDK + a loopback HTTP fixture. No credentials, account,
// DNS, hosted execution or third-party traffic are required.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { allocate } from "../src/allocation.mjs";
import { createPlanBridge, operationKey } from "../src/bridge.mjs";
import { primitiveTarget } from "../src/primitive.mjs";
import { createMemoryStore } from "../src/stores/memory.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";

const data = {
  tenantId: "tenant-test",
  actorId: "actor-test",
  planId: "plan-test",
  sourceVersion: 1,
};
const key = operationKey(data.tenantId, data.planId, 1);
const id = "run_" + "a".repeat(32);
const receipt = {
  id,
  job: "plan-allocation",
  versionId: "ver_" + "1".repeat(32),
  status: "queued",
  createdAt: new Date(0).toISOString(),
  statusUrl: "/v1/runs/" + id,
};

async function fixture(t, respond) {
  const requests = [];
  const identity = {
    workspaceId: "local",
    projectId: "bridge",
    environment: "development",
  };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    if (req.headers.authorization !== "Bearer demo-only") {
      res.writeHead(401).end();
      return;
    }
    const request = {
      method: req.method,
      path: req.url,
      body,
      key: req.headers["idempotency-key"],
    };
    requests.push(request);
    if (req.url === "/v1/me") {
      res.writeHead(200).end(JSON.stringify(identity));
      return;
    }
    respond(request, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const store = createMemoryStore();
  store.putSource(data.tenantId, data.planId, 1, syntheticPlan());
  const hosted = primitiveTarget({
    baseUrl: "http://127.0.0.1:" + server.address().port,
    apiKey: "demo-only",
    projectId: identity.projectId,
    environment: identity.environment,
    expectedVersionId: receipt.versionId,
  });
  const processJob = () =>
    createPlanBridge({
      store,
      authorize: async () => true,
      rollout: () => "hosted",
      hosted,
    }).processPlanJob(data);
  return { requests, store, processJob };
}

test("SDK 0.2.0 sends one stable, data-minimized request after a lost response and a malformed 202", async (t) => {
  let submissions = 0;
  const { requests, store, processJob } = await fixture(t, (request, res) => {
    if (request.method === "POST") {
      submissions++;
      if (submissions === 1) return res.destroy();
      if (submissions === 2)
        return res
          .writeHead(202)
          .end(JSON.stringify({ ...receipt, id: "wrong" }));
      return res.writeHead(202).end(JSON.stringify(receipt));
    }
    const output = allocate({ v: 1, operationKey: key, ...syntheticPlan() });
    res
      .writeHead(200)
      .end(JSON.stringify({ ...receipt, status: "succeeded", output }));
  });
  for (let i = 0; i < 2; i++) {
    await assert.rejects(processJob(), {
      code: "submit_unknown",
      permanent: false,
    });
    assert.equal(store.operation(key).remoteRunId, null);
  }
  assert.equal((await processJob()).written, true);
  const posts = requests.filter((r) => r.method === "POST");
  assert.equal(posts.length, 3);
  for (const post of posts) {
    assert.deepEqual(post, {
      method: "POST",
      path: "/v1/jobs/plan-allocation/runs",
      key,
      body: JSON.stringify({
        input: { v: 1, operationKey: key, ...syntheticPlan() },
      }),
    });
  }
  assert.equal(requests.at(-1).path, "/v1/runs/" + id);
  assert.equal(store.reports().length, 1);
});

test("SDK JobsError 409 with idempotency_conflict closes the operation", async (t) => {
  const { store, requests, processJob } = await fixture(t, (_request, res) => {
    res.writeHead(409).end(
      JSON.stringify({
        error: { code: "idempotency_conflict", message: "changed" },
      }),
    );
  });
  await assert.rejects(processJob(), {
    code: "idempotency_conflict",
    permanent: true,
  });
  assert.equal(store.operation(key).state, "conflict");
  assert.equal(requests.length, 2);
});

test("a malformed read cannot switch version or cause a fresh POST", async (t) => {
  const { processJob, store, requests } = await fixture(t, (request, res) => {
    if (request.method === "POST")
      return res.writeHead(202).end(JSON.stringify(receipt));
    res
      .writeHead(200)
      .end(JSON.stringify({ ...receipt, versionId: "ver_" + "2".repeat(32) }));
  });
  for (let i = 0; i < 2; i++)
    await assert.rejects(processJob(), { code: "bad_run", permanent: true });
  assert.equal(store.reports().length, 0);
  assert.equal(requests.filter((r) => r.method === "POST").length, 1);
  assert.equal(store.operation(key).remoteRunId, id);
});
