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

async function fixture(t, respond, identityStatus) {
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
      if (identityStatus) return res.writeHead(identityStatus).end();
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
  const processJob = (maxSubmitAttempts) =>
    createPlanBridge({
      store,
      authorize: async () => true,
      rollout: () => "hosted",
      hosted,
      maxSubmitAttempts,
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

test("one submission attempt blocks redelivery on either side of acceptance", async (t) => {
  for (const accept of [false, true]) {
    const accepted = new Map();
    const { requests, processJob, store } = await fixture(t, (request, res) => {
      if (request.method === "POST" && accept)
        accepted.set(request.key, receipt.id);
      res.destroy();
    });
    await assert.rejects(processJob(1), {
      code: "submit_unconfirmed",
      permanent: true,
    });
    // A new worker using the default budget must respect the durable hold.
    await assert.rejects(processJob(), {
      code: "submit_unconfirmed",
      permanent: true,
    });
    assert.equal(accepted.has(key), accept);
    assert.deepEqual(
      requests.map(({ method, path }) => [method, path]),
      [
        ["GET", "/v1/me"],
        ["POST", "/v1/jobs/plan-allocation/runs"],
      ],
    );
    assert.equal(requests[1].key, key);
    const op = store.operation(key);
    assert.equal(op.state, "blocked");
    assert.equal(op.submitAttempts, 1);
    assert.equal(op.remoteRunId, null);
    assert.equal(store.reports().length, 0);
  }
});

test("a restart with a higher budget cannot resend after the hold write fails", async (t) => {
  const { requests, processJob, store } = await fixture(t, (_request, res) => {
    res.destroy();
  });
  const save = store.save;
  store.save = async (op) => {
    if (op.state === "blocked") throw new Error("interrupted before hold");
    return save(op);
  };
  await assert.rejects(processJob(1), /interrupted before hold/);
  assert.equal(store.operation(key).state, "pending");
  assert.equal(store.operation(key).submitAttempts, 1);
  store.save = save;
  await assert.rejects(processJob(5), {
    code: "submit_unconfirmed",
    permanent: true,
  });
  assert.deepEqual(
    requests.map((r) => r.method),
    ["GET", "POST"],
  );
  assert.equal(store.operation(key).state, "blocked");
  assert.equal(store.operation(key).submitLimit, 1);
  assert.equal(store.reports().length, 0);
});

test("a smaller submission budget stays in force after a restart", async (t) => {
  const { requests, processJob, store } = await fixture(t, (_request, res) => {
    res.destroy();
  });
  for (const limit of [5, 3]) {
    await assert.rejects(processJob(limit), { code: "submit_unknown" });
    assert.equal(store.operation(key).submitLimit, limit);
  }
  await assert.rejects(processJob(5), { code: "submit_unconfirmed" });
  assert.equal(store.operation(key).state, "blocked");
  assert.equal(store.operation(key).submitLimit, 3);
  assert.equal(requests.filter((r) => r.method === "POST").length, 3);
});

test("a submission pause blocks another send even with budget left", async (t) => {
  for (const status of [402, 429]) {
    let count = 0;
    const { requests, processJob, store } = await fixture(t, (_req, res) => {
      if (status === 429 && ++count === 1) return res.destroy();
      res.writeHead(status, { "Retry-After": "60" }).end(
        JSON.stringify({
          error: { code: "limit", message: "private-provider-text" },
        }),
      );
    });
    if (status === 429)
      await assert.rejects(processJob(), { code: "submit_unknown" });
    const code = "submit_paused_" + status;
    await assert.rejects(processJob(), { code, permanent: true });
    const before = requests.length;
    await assert.rejects(processJob(20), { code, permanent: true });
    assert.equal(requests.length, before);
    const row = store.operation(key);
    assert.equal(row.state, "blocked");
    assert.equal(row.errorCode, code);
    assert.equal(row.submitAttempts, status === 429 ? 2 : 1);
    assert.equal(row.remoteRunId, null);
    assert(row.hostedTarget);
    const posts = requests.filter((r) => r.method === "POST");
    assert.equal(posts.length, row.submitAttempts);
    assert(posts.every((r) => r.key === key && r.body === posts[0].body));
  }
});

test("a paused status read stops this delivery and preserves the receipt", async (t) => {
  let paused = true;
  const { requests, store, processJob } = await fixture(t, (req, res) => {
    if (req.method === "POST")
      return res.writeHead(202).end(JSON.stringify(receipt));
    if (paused) return res.writeHead(429).end();
    const output = allocate({ v: 1, operationKey: key, ...syntheticPlan() });
    res
      .writeHead(200)
      .end(JSON.stringify({ ...receipt, status: "succeeded", output }));
  });
  await assert.rejects(processJob(), {
    code: "status_paused_429",
    permanent: true,
  });
  assert.equal(store.operation(key).remoteRunId, id);
  paused = false;
  assert.equal((await processJob()).written, true);
  assert.equal(requests.filter((r) => r.method === "POST").length, 1);
});

test("a paused identity lookup stops this delivery before submission", async (t) => {
  for (const status of [402, 429]) {
    const { requests, processJob, store } = await fixture(
      t,
      () => assert.fail("unexpected request"),
      status,
    );
    await assert.rejects(processJob(), {
      code: "identity_paused_" + status,
      permanent: true,
    });
    assert.deepEqual(
      requests.map((r) => r.path),
      ["/v1/me"],
    );
    assert.equal(store.operation(key).submitAttempts, 0);
  }
});

test("an uncertain pause write stops the delivery and leaves the lease alone", async (t) => {
  for (const committed of [false, true]) {
    const { requests, processJob, store } = await fixture(
      t,
      (_request, res) => {
        res.writeHead(429).end();
      },
    );
    const save = store.save;
    store.save = async (op) => {
      if (op.state !== "blocked") return save(op);
      if (committed) await save(op);
      throw new Error("private-database-text");
    };
    await assert.rejects(processJob(), {
      code: "submit_paused_429_hold_unknown",
      permanent: true,
    });
    const row = store.operation(key);
    assert.equal(row.state, committed ? "blocked" : "pending");
    assert(row.leaseId);
    store.save = save;
    await assert.rejects(processJob(), {
      code: committed ? "submit_paused_429" : "operation_busy",
    });
    assert.deepEqual(
      requests.map((r) => r.method),
      ["GET", "POST"],
    );
  }
});

test("a cleanup error cannot turn a pause into a queue retry", async (t) => {
  const { processJob, store } = await fixture(t, (_req, res) => {
    res.writeHead(402).end();
  });
  store.release = async () => {
    throw new Error("private-database-text");
  };
  await assert.rejects(processJob(), {
    code: "submit_paused_402",
    permanent: true,
  });
  assert.equal(store.operation(key).state, "blocked");
});
