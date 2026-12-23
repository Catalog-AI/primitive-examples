import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { inspect } from 'node:util';
import type { Target } from './inventory-tools.ts';
import { verifyTarget, type ExpectedTarget } from './verify-target.ts';

const apiKey = 'synthetic-key';
const expected: ExpectedTarget = {
  workspaceId: 'ws_' + '1'.repeat(32),
  projectId: 'prj_' + '2'.repeat(32),
  inventoryVersion: 'ver_' + '3'.repeat(32),
  reviewedDigest: 'a'.repeat(64),
  budgetRevision: 'Budget:2026-Q1',
};
const identity = {
  workspaceId: expected.workspaceId,
  projectId: expected.projectId,
  environment: 'development',
  scopes: ['run', 'read'],
};
const version = {
  id: expected.inventoryVersion,
  name: 'inventory',
  active: true,
  createdAt: '2026-01-15T12:00:00.000Z',
  digest: expected.reviewedDigest,
  timeoutSeconds: 120,
  maxAttempts: 2,
};
const job = {
  name: 'inventory',
  activeVersionId: expected.inventoryVersion,
  versions: [version],
};

const meUrl = 'https://primitivesystems.dev/v1/me';
const jobsUrl = 'https://primitivesystems.dev/v1/jobs';
const reads = [meUrl, jobsUrl].map((url) => `GET ${url} Bearer ${apiKey}`);

const badConfig = 'Configure the key and expected target first';
const badIdentity = 'Wrong project, environment or permissions';
const badSettings = 'Check the active inventory version and settings';
const badDigest = 'Check the active bundle against the reviewed digest';
const unreadable = 'Could not read the deployment';

let requests: string[] = [];
let me: unknown;
let list: unknown;
let respond: (url: string) => Response | Promise<Response>;

const healthy = (url: string) => {
  if (url === meUrl) return Response.json(me);
  if (url === jobsUrl) return Response.json(list);
  return new Response(null, { status: 404 });
};

// Installed before any SDK call. Nothing here can reach the network.
// Requests are recorded, not asserted here: verifyTarget would hide the failure.
mock.method(
  globalThis,
  'fetch',
  async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const authorization = new Headers(init?.headers).get('authorization');
    requests.push(`${init?.method} ${url} ${authorization}`);
    return respond(url);
  },
);

beforeEach(() => {
  requests = [];
  me = identity;
  list = { items: [job] };
  respond = healthy;
});

async function refuses(
  message: string,
  count: number,
  key: unknown = apiKey,
  config: unknown = expected,
) {
  requests = [];
  await assert.rejects(
    verifyTarget(key as string, config as ExpectedTarget),
    (error: unknown) => {
      assert(error instanceof Error);
      assert.equal(error.message, message);
      assert.equal(error.cause, undefined);
      assert.doesNotMatch(
        inspect(error, { showHidden: true }),
        /synthetic-key|upstream-secret/,
      );
      return true;
    },
  );
  assert.deepEqual(requests, reads.slice(0, count));
}

test('returns a Target after exactly two GETs', async () => {
  const result = await verifyTarget(apiKey, expected);
  const target: Target = result.target;
  assert.deepEqual(target, {
    project: expected.projectId,
    environment: 'development',
    inventoryVersion: expected.inventoryVersion,
    budgetRevision: expected.budgetRevision,
  });
  assert.deepEqual(requests, reads);
});

test('accepts every budget label that Target allows', async () => {
  for (const budgetRevision of ['7', 'v1', 'A._:-z', 'B'.repeat(100)]) {
    const { target } = await verifyTarget(apiKey, {
      ...expected,
      budgetRevision,
    });
    assert.equal(target.budgetRevision, budgetRevision);
  }
});

test('refuses invalid configuration without a request', async () => {
  for (const key of ['', ' ', 7, null, [apiKey]])
    await refuses(badConfig, 0, key);
  for (const [field, value] of Object.entries(expected))
    for (const invalid of ['', `${value} `, undefined, null, 7, [value]])
      await refuses(badConfig, 0, apiKey, { ...expected, [field]: invalid });
  for (const override of [
    { reviewedDigest: 'A'.repeat(64) },
    { budgetRevision: ':starts-with-punctuation' },
    { budgetRevision: 'b'.repeat(101) },
  ])
    await refuses(badConfig, 0, apiKey, { ...expected, ...override });
});

test('uses the values reviewed at call time', async () => {
  const config = { ...expected };
  const pending = verifyTarget(apiKey, config);
  config.workspaceId = 'ws_' + '9'.repeat(32);
  config.projectId = 'prj_' + '9'.repeat(32);
  config.inventoryVersion = 'ver_' + '9'.repeat(32);
  config.reviewedDigest = '9'.repeat(64);
  config.budgetRevision = 'changed';
  const { target } = await pending;
  assert.equal(target.project, expected.projectId);
  assert.equal(target.inventoryVersion, expected.inventoryVersion);
  assert.equal(target.budgetRevision, expected.budgetRevision);
});

test('stops after one GET on the wrong identity or scopes', async () => {
  for (const override of [
    { workspaceId: 'ws_' + '9'.repeat(32) },
    { projectId: 'prj_' + '9'.repeat(32) },
    { environment: 'production' },
    { scopes: ['read,run'] },
    { scopes: 'read,run' },
    { scopes: [] },
    { scopes: ['read'] },
    { scopes: ['read', 'read'] },
    { scopes: ['read', 'run', 'run'] },
    { scopes: ['read', 'run', 'admin'] },
    { scopes: null },
  ]) {
    me = { ...identity, ...override };
    await refuses(badIdentity, 1);
  }
});

test('refuses wrong active version or settings', async () => {
  const otherVersion = 'ver_' + '9'.repeat(32);
  for (const items of [
    [],
    [{ ...job, name: 'other' }],
    [{ ...job, activeVersionId: otherVersion }],
    [{ ...job, versions: [] }],
    ...[
      { id: otherVersion },
      { active: false },
      { active: 'true' },
      { name: 'other' },
      { timeoutSeconds: 121 },
      { timeoutSeconds: '120' },
      { maxAttempts: 1 },
    ].map((override) => [{ ...job, versions: [{ ...version, ...override }] }]),
  ]) {
    list = { items };
    await refuses(badSettings, 2);
  }
});

test('refuses anything but the exact digest', async () => {
  for (const digest of [
    'f'.repeat(64),
    'A'.repeat(64),
    [expected.reviewedDigest],
    undefined,
  ]) {
    list = { items: [{ ...job, versions: [{ ...version, digest }] }] };
    await refuses(badDigest, 2);
  }
});

test('redacts upstream failures and never retries', async () => {
  const body = `upstream-secret ${apiKey}`;
  for (const [failing, count] of [
    [meUrl, 1],
    [jobsUrl, 2],
  ] as const)
    for (const fail of [
      () => Response.json({ error: { message: body } }, { status: 503 }),
      () => Response.json({ error: { message: body } }, { status: 401 }),
      () => new Response(body),
      () => Promise.reject(new Error(body)),
    ]) {
      respond = (url) => (url === failing ? fail() : healthy(url));
      await refuses(unreadable, count);
    }
});

test('stops waiting when a read hangs', { timeout: 5_000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [hanging, count] of [
    [meUrl, 1],
    [jobsUrl, 2],
  ] as const) {
    respond = (url) =>
      url === hanging ? new Promise<Response>(() => {}) : healthy(url);
    const pending = refuses(unreadable, count);
    while (requests.length < count)
      await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(10_000);
    await pending;
  }
});
