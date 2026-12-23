import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { demo } from './local.mjs';

test('the SDK and session storage stay on the server', () => {
  function scripts(dir) {
    return readdirSync(dir, { recursive: true })
      .filter(file => file.endsWith('.js'))
      .map(file => readFileSync(dir + '/' + file, 'utf8')).join('\n');
  }
  const client = scripts('build/client');
  const server = scripts('build/server');
  assert.ok(client.length);
  for (const marker of ['DEMO_TOKEN', 'reorder-session', 'node:sqlite', '@primitivesystemsdev/sdk']) {
    assert.ok(server.includes(marker), marker);
    assert.ok(!client.includes(marker), marker);
  }
});

test('native forms, stale tabs, two users and two process restarts', { timeout: 20000 }, async t => {
  const calls = [];
  const fixture = await demo(call => calls.push(call));
  t.after(() => fixture.close());
  const base = await fixture.restart();

  function session() {
    let cookie = '';
    return async (action, values = {}, expected = action ? 303 : 200, enhanced = false) => {
      const url = action ? base + '/?/' + action : base + '/';
      const headers = { cookie, accept: enhanced ? 'application/json' : 'text/html', origin: base };
      const body = action ? new URLSearchParams(values) : undefined;
      const r = await fetch(url, { headers, method: action ? 'POST' : 'GET', body, redirect: 'manual' });
      const page = await r.text();
      assert.equal(r.status, expected, page.slice(0, 200));
      if (enhanced) {
        const result = JSON.parse(page);
        assert.equal(result.type, 'redirect');
        assert.equal(result.location, '/');
        assert.equal(result.status, 303);
      }
      if (expected === 303) assert.equal(r.headers.get('location'), '/');
      const set = r.headers.get('set-cookie');
      if (set) {
        assert.match(set, /HttpOnly/i);
        cookie = set.split(';')[0];
      }
      if (!action) assert.match(r.headers.get('cache-control'), /no-store/);
      assert.doesNotMatch(page, /run_[a-f0-9]{32}|reorder\/[a-f0-9-]{36}/);
      return page;
    };
  }

  const a = session(), b = session();
  await a('start', { snapshot: 'mixed' }, 401);
  await a('login');
  await b('login');
  assert.match(await a('start', { snapshot: '' }, 422), /Choose a demand snapshot/);
  assert.equal(calls.length, 0);
  await Promise.all([a('start', { snapshot: 'mixed' }), a('start', { snapshot: 'mixed' })]);
  assert.equal(calls.length, 1);
  assert.match(await a('start', { snapshot: 'sparse' }, 409), /different snapshot/);
  assert.equal(await fixture.restart(), base);
  assert.match(await a(), /Recover the saved request/);
  assert.match(await b(), /Choose one/);
  const runId = [...fixture.runs.values()][0].run.id;
  await b('recover', { runId }, 404);
  assert.equal(calls.length, 1);
  await a('recover', { snapshot: 'sparse' });
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(fixture.runs.size, 1);

  assert.equal(await fixture.restart(), base);
  assert.match(await a(), /Order 22 units when stock falls to 10 or less/);
  assert.deepEqual(calls[2], { read: runId });
  await a('recover');
  assert.equal(calls.length, 3);
  assert.match(await b(), /Choose one/);

  // The enhanced form transport follows the same action and return path.
  await b('start', { snapshot: 'sparse' }, 200, true);
  await b('recover', {}, 200, true);
  assert.match(await b(), /Order 30 units when stock falls to 0 or less/);
  assert.equal(fixture.runs.size, 2);
  assert.notEqual(calls[3].key, calls[0].key);
  assert.match(await a(), /Order 22 units when stock falls to 10 or less/);
});
