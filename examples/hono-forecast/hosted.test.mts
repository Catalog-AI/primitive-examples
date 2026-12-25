import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Hono } from "hono";
import { hostedForecastRoutes } from "./hosted.mts";

type Query = Parameters<typeof hostedForecastRoutes>[0];
type Authorize = Parameters<typeof hostedForecastRoutes>[1];

const access = {
  owner: "owner-1",
  readKey: "fake-not-a-key",
  target: {
    workspaceId: "workspace-1", projectId: "project-1", versionId: "version-1",
    name: "forecast", digest: "fake-digest", maxCreditMicroUsd: 1,
  },
};

// Every case returns before the helper creates an SDK reader.
function setup() {
  const query = mock.fn<Query>(async () => ({ rows: [] }));
  const authorize = mock.fn<Authorize>(async () => access);
  const app = new Hono().route("/forecasts", hostedForecastRoutes(query, authorize));
  const send = async (method = "GET", id = "trial-1") => app.request(`/forecasts/${id}`, { method });
  return { query, authorize, send };
}

async function expectReply(response: Response, code: number, status: string) {
  assert.equal(response.status, code);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { status });
}

for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
  test(`${method} reaches neither auth nor storage`, async () => {
    const { query, authorize, send } = setup();
    const response = await send(method);
    assert.equal(response.status, method === "HEAD" ? 405 : 404);
    if (method === "HEAD") {
      assert.equal(response.headers.get("allow"), "GET");
      assert.equal(await response.text(), "");
    }
    assert.equal(authorize.mock.callCount(), 0);
    assert.equal(query.mock.callCount(), 0);
  });
}

test("an invalid ID reaches neither auth nor storage", async () => {
  const { query, authorize, send } = setup();
  await expectReply(await send("GET", "bad.id"), 404, "missing");
  assert.equal(authorize.mock.callCount(), 0);
  assert.equal(query.mock.callCount(), 0);
});

test("a denied identity does not reach storage", async () => {
  const { query, authorize, send } = setup();
  authorize.mock.mockImplementation(async () => null);
  await expectReply(await send(), 404, "missing");
  assert.equal(authorize.mock.callCount(), 1);
  assert.equal(query.mock.callCount(), 0);
});

test("a missing trial uses one scoped read", async () => {
  const { query, authorize, send } = setup();
  await expectReply(await send(), 404, "missing");
  const [request, id] = authorize.mock.calls[0]!.arguments;
  assert.equal(new URL(request.url).pathname, "/forecasts/trial-1");
  assert.equal(id, "trial-1");
  assert.equal(query.mock.callCount(), 1);
  const [sql, values] = query.mock.calls[0]!.arguments;
  assert.match(sql, /^SELECT /);
  assert.deepEqual(values, ["workspace-1", "project-1", "owner-1", "trial-1"]);
});

test("a storage failure exposes and logs nothing", async (t) => {
  const logs = (["debug", "info", "log", "warn", "error"] as const)
    .map((name) => t.mock.method(console, name, () => {}));
  const { query, send } = setup();
  query.mock.mockImplementation(async () => { throw new Error("private database detail"); });
  // The exact body check also rejects any leaked error detail.
  await expectReply(await send(), 503, "unverified");
  assert.equal(query.mock.callCount(), 1);
  for (const log of logs) assert.equal(log.mock.callCount(), 0);
});
