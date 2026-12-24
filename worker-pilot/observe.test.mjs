import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWindow } from './observe.mjs';
import { parseTrace, replay } from './replay.mjs';

const MS = 1_000_000n;
const DAY = 86_400_000n * MS;

// Starts away from zero so the tests also prove arrivals are relative.
function fakeClock() {
  let ns = 5_000n * MS;
  const now = () => ns;
  now.advance = (step) => { ns += step; };
  return now;
}

test('excludes waits and keeps arrival order when starts and finishes are out of order', async () => {
  const clock = fakeClock();
  const w = createWindow(clock);
  const gateA = Promise.withResolvers();
  const gateB = Promise.withResolvers();

  const a = w.arrive();
  clock.advance(10_900_000n);
  const b = w.arrive(); // 10.9 ms, rounds down to 10
  clock.advance(90n * MS);
  const runB = b.run(() => gateB.promise);
  clock.advance(50n * MS);
  const runA = a.run(() => gateA.promise);
  clock.advance(20n * MS + 1n);
  gateA.resolve('a');
  assert.equal(await runA, 'a'); // 20 ms + 1 ns, rounds up to 21
  clock.advance(30n * MS);
  gateB.resolve('b');
  assert.equal(await runB, 'b'); // 100 ms + 1 ns, rounds up to 101

  const text = w.csv();
  assert.equal(text, '0,21\n10,101\n');
  const rows = parseTrace(text);
  assert.deepEqual(rows, [[0, 21], [10, 101]]);
  const result = replay(rows, { slots: 1, deadlineMs: 100 });
  assert.equal(result.maxWaitMs, 11);
  assert.equal(result.lastFinishMs, 122);
  assert.equal(result.late, 1);
});

test('passes through values and thrown errors, and records only timings', async () => {
  const clock = fakeClock();
  const w = createWindow(clock);
  const [first, second, third] = [w.arrive(), w.arrive(), w.arrive()];
  const value = { customer: 'private' };
  const error = new Error('private');

  assert.equal(await first.run(async () => { clock.advance(2n * MS); return value; }), value);
  await assert.rejects(
    second.run(() => { clock.advance(3n * MS); throw error; }),
    (thrown) => thrown === error,
  );
  await assert.rejects(
    third.run(async () => { clock.advance(4n * MS); throw error; }),
    (thrown) => thrown === error,
  );
  assert.equal(w.csv(), '0,2\n0,3\n0,4\n');
});

test('runs each arrival once', async () => {
  const w = createWindow(fakeClock());
  const job = w.arrive();
  const gate = Promise.withResolvers();
  let calls = 0;
  const task = () => { calls++; return gate.promise; };

  await assert.rejects(job.run(), TypeError); // Does not use up the arrival.
  const running = job.run(task);
  await assert.rejects(job.run(task), /already been run/);
  gate.resolve();
  await running;
  await assert.rejects(job.run(task), /already been run/);
  assert.equal(calls, 1);
  assert.equal(w.csv(), '0,1\n');
});

test('refuses empty and unfinished windows', async () => {
  const w = createWindow(fakeClock());
  assert.throws(() => w.csv(), /no arrivals/);

  const job = w.arrive();
  assert.throws(() => w.csv(), /unfinished/);
  const gate = Promise.withResolvers();
  const running = job.run(() => gate.promise);
  assert.throws(() => w.csv(), /unfinished/);
  gate.resolve();
  await running;
  assert.equal(w.csv(), '0,1\n');

  w.arrive();
  assert.throws(() => w.csv(), /unfinished/);
});

test('rounds back-to-back short runs up to at least 1 ms', async () => {
  const clock = fakeClock();
  const w = createWindow(clock);
  for (const elapsed of [0n, 1n, MS, MS + 1n]) {
    await w.arrive().run(() => clock.advance(elapsed));
  }
  assert.equal(w.csv(), '0,1\n0,1\n0,1\n1,2\n');
});

test('works with the default clock', async () => {
  const w = createWindow();
  await w.arrive().run(() => {});
  await w.arrive().run(() => {});
  const rows = parseTrace(w.csv());
  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], 0);
});

test('accepts the largest arrival and run, then refuses a later arrival', async () => {
  const clock = fakeClock();
  const w = createWindow(clock);
  await w.arrive().run(() => clock.advance(DAY));
  await w.arrive().run(() => {});
  assert.deepEqual(parseTrace(w.csv()), [[0, 86_400_000], [86_400_000, 1]]);

  clock.advance(MS);
  assert.equal(await w.arrive().run(() => 'done'), 'done');
  assert.throws(() => w.csv(), /an arrival is more than/);
});

test('refuses a run over the limit without changing its result', async () => {
  const clock = fakeClock();
  const w = createWindow(clock);
  assert.equal(await w.arrive().run(() => { clock.advance(DAY + 1n); return 'done'; }), 'done');
  assert.throws(() => w.csv(), /a run took more than/);
});

test('accepts 10,000 arrivals and refuses one more without blocking its work', async () => {
  const w = createWindow(fakeClock());
  for (let i = 0; i < 10_000; i++) await w.arrive().run(() => {});
  assert.equal(parseTrace(w.csv()).length, 10_000);

  assert.equal(await w.arrive().run(() => 'done'), 'done');
  assert.throws(() => w.csv(), /more than 10000 arrivals/);
});

test('a backward clock spoils the window but not the task', async () => {
  const clock = fakeClock();
  const w = createWindow(clock);
  const error = new Error('task failed');
  await assert.rejects(
    w.arrive().run(() => { clock.advance(-1n); throw error; }),
    (thrown) => thrown === error,
  );
  assert.throws(() => w.csv(), /clock went backward/);

  clock.advance(DAY);
  assert.equal(await w.arrive().run(() => 'done'), 'done');
  assert.throws(() => w.csv(), /clock went backward/);
});

test('a broken clock spoils the window but not the task', async () => {
  for (const now of [() => { throw new Error('clock failed'); }, () => 1]) {
    const w = createWindow(now);
    assert.equal(await w.arrive().run(() => 'done'), 'done');
    assert.throws(() => w.csv(), /did not return a bigint/);
  }
});
