import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTrace, replay } from './replay.mjs';

const DAY = 86_400_000;

test('burst queues in input order and ties go to the lowest slot', () => {
  const rows = [[0, 100], [0, 100], [0, 100], [0, 100]];
  assert.deepEqual(replay(rows, { slots: 2, deadlineMs: 100 }), {
    count: 4,
    slots: 2,
    late: 2,
    p95WaitMs: 100,
    p95TotalMs: 200,
    maxWaitMs: 100,
    maxTotalMs: 200,
    lastFinishMs: 200,
    schedule: [
      { slot: 0, startMs: 0, finishMs: 100, waitMs: 0, totalMs: 100 },
      { slot: 1, startMs: 0, finishMs: 100, waitMs: 0, totalMs: 100 },
      { slot: 0, startMs: 100, finishMs: 200, waitMs: 100, totalMs: 200 },
      { slot: 1, startMs: 100, finishMs: 200, waitMs: 100, totalMs: 200 },
    ],
  });
});

test('mixed durations use the earliest free slot and an exact deadline passes', () => {
  const rows = [[0, 100], [0, 10], [5, 20], [12, 5], [200, 1]];
  assert.deepEqual(replay(rows, { slots: 2, deadlineMs: 25 }), {
    count: 5,
    slots: 2,
    late: 1,
    p95WaitMs: 18,
    p95TotalMs: 100,
    maxWaitMs: 18,
    maxTotalMs: 100,
    lastFinishMs: 201,
    schedule: [
      { slot: 0, startMs: 0, finishMs: 100, waitMs: 0, totalMs: 100 },
      { slot: 1, startMs: 0, finishMs: 10, waitMs: 0, totalMs: 10 },
      { slot: 1, startMs: 10, finishMs: 30, waitMs: 5, totalMs: 25 },
      { slot: 1, startMs: 30, finishMs: 35, waitMs: 18, totalMs: 23 },
      // Both slots are idle; slot 1 has been free longer.
      { slot: 1, startMs: 200, finishMs: 201, waitMs: 0, totalMs: 1 },
    ],
  });
  assert.equal(replay(rows, { slots: 2, deadlineMs: 24 }).late, 2);
});

test('p95 can meet the deadline while the tail misses it', () => {
  const trace = (slow) => Array.from({ length: 100 }, (_, i) => [i * 1000, i < slow ? 900 : 100]);
  const five = replay(trace(5), { slots: 1, deadlineMs: 500 });
  assert.equal(five.p95TotalMs, 100);
  assert.equal(five.late, 5);
  assert.equal(five.maxTotalMs, 900);
  assert.equal(replay(trace(6), { slots: 1, deadlineMs: 500 }).p95TotalMs, 900);
});

test('longest supported run stays exact', () => {
  const rows = parseTrace(`${DAY},${DAY}\n`.repeat(10_000));
  const result = replay(rows, { slots: 1, deadlineMs: DAY });
  assert.equal(result.count, 10_000);
  assert.equal(result.late, 9_999);
  assert.equal(result.p95WaitMs, 9_499 * DAY);
  assert.equal(result.p95TotalMs, 9_500 * DAY);
  assert.equal(result.maxWaitMs, 9_999 * DAY);
  assert.equal(result.maxTotalMs, 10_000 * DAY);
  assert.equal(result.lastFinishMs, 10_001 * DAY);
});

test('replay accepts 64 slots and does not change its input', () => {
  const rows = Object.freeze([Object.freeze([0, 1]), Object.freeze([0, 2])]);
  const result = replay(rows, Object.freeze({ slots: 64, deadlineMs: 1 }));
  assert.deepEqual(result.schedule.map((job) => job.slot), [0, 1]);
  assert.deepEqual(rows, [[0, 1], [0, 2]]);
});

test('replay rejects invalid options', () => {
  for (const slots of [undefined, null, 0, 65, 1.5, NaN, '1', 1n]) {
    assert.throws(() => replay([[0, 1]], { slots, deadlineMs: 1 }), /^RangeError: slots must be/);
  }
  for (const deadlineMs of [undefined, null, 0, DAY + 1, 1.5, Infinity, '1']) {
    assert.throws(() => replay([[0, 1]], { slots: 1, deadlineMs }), /^RangeError: deadlineMs must be/);
  }
  assert.throws(() => replay([[0, 1]]), /slots must be/);
  assert.throws(() => replay([[0, 1]], null), /slots must be/);
});

test('replay rejects invalid rows', () => {
  const options = { slots: 1, deadlineMs: 1 };
  for (const rows of [undefined, null, '0,1', { length: 1 }]) {
    assert.throws(() => replay(rows, options), { message: 'rows must be an array' });
  }
  for (const rows of [[], new Array(10_001).fill([0, 1])]) {
    assert.throws(() => replay(rows, options), { message: 'rows must contain 1 to 10000 entries' });
  }
  for (const row of [undefined, null, 'ab', [], [0], [0, 1, 2]]) {
    assert.throws(() => replay([[0, 1], row], options), {
      message: 'row 2: expected [arrivalMs, runMs]',
    });
  }
  for (const arrival of [-1, 0.5, DAY + 1, NaN, '0', null]) {
    assert.throws(() => replay([[arrival, 1]], options), /^RangeError: row 1: arrival must be/);
  }
  for (const run of [0, -1, 1.5, DAY + 1, Infinity, '1', undefined]) {
    assert.throws(() => replay([[0, run]], options), /^RangeError: row 1: run must be/);
  }
  assert.throws(() => replay([[2, 1], [1, 1]], options), {
    message: 'row 2: arrival is earlier than the previous row',
  });
});

test('parseTrace accepts LF, CRLF and an optional final newline', () => {
  const rows = [[0, 1], [5, DAY]];
  for (const text of [`0,1\n5,${DAY}`, `0,1\n5,${DAY}\n`, `0,1\r\n5,${DAY}`, `0,1\r\n5,${DAY}\r\n`]) {
    assert.deepEqual(parseTrace(text), rows);
  }
});

test('parseTrace rejects malformed lines by number and reason only', () => {
  const message = 'line 2: expected two unsigned integers separated by a comma';
  const bad = [
    '', 'private-id,1', 'arrivalMs,runMs', '1', '1,2,3', '1,', ',1', ' 1,2', '1, 2', '1,2 ',
    '01,2', '1,02', '+1,2', '-1,2', '1.0,2', '1e3,2', '"1",2', '1;2', '[1,2]', '1,2\r3,4', '１,2',
  ];
  for (const line of bad) {
    assert.throws(() => parseTrace(`0,1\n${line}\n3,1`), { message });
  }
});

test('parseTrace rejects out-of-range values, bad order and bad sizes', () => {
  assert.throws(() => parseTrace(`0,1\n${DAY + 1},1`), /^RangeError: line 2: arrival must be/);
  assert.throws(() => parseTrace('0,1\n1,0'), /^RangeError: line 2: run must be/);
  assert.throws(() => parseTrace(`0,${'9'.repeat(400)}`), /^RangeError: line 1: run must be/);
  assert.throws(() => parseTrace('2,1\n1,1'), {
    message: 'line 2: arrival is earlier than the previous row',
  });
  assert.throws(() => parseTrace('0,1\n'.repeat(10_001)), { message: 'line 10001: more than 10000 rows' });
  assert.throws(() => parseTrace('1'.repeat(256 * 1024)), /line 1: expected/);
  assert.throws(() => parseTrace('1'.repeat(256 * 1024 + 1)), { message: 'trace exceeds 256 KiB' });
  assert.throws(() => parseTrace(''), { message: 'trace is empty' });
  assert.throws(() => parseTrace('\n'), /^SyntaxError: line 1: expected/);
  for (const text of [undefined, null, 1, [], new Uint8Array(1)]) {
    assert.throws(() => parseTrace(text), { message: 'trace must be a string' });
  }
});

test('reproduce the predictions in the published export measurements without timing this machine', () => {
  const path = new URL('./measurements/six-exports.ndjson', import.meta.url);
  const batches = readFileSync(path, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(batches.length, 10);
  for (const batch of batches) {
    const { rows, deadlineMs } = batch;
    assert.equal(rows.length, 6);
    assert.equal(batch.outputsMatched, rows.length);
    assert.equal(deadlineMs, 200);
    const shared = replay(rows, { slots: 2, deadlineMs });
    assert.equal(shared.lastFinishMs, batch.replayLastMs);
    assert.equal(shared.late, batch.replayLate);
    const [a, b] = [0, 1].map(side =>
      replay(rows.filter((_, i) => i % 2 === side), { slots: 1, deadlineMs }));
    assert.equal(Math.max(a.lastFinishMs, b.lastFinishMs), batch.partitionLastMs);
    assert.equal(a.late + b.late, batch.partitionLate);
  }
  assert.equal(batches.filter(b => b.replayLate > 0).length, 0);
  assert.equal(batches.filter(b => b.partitionLate > 0).length, 1);
  assert.equal(batches.filter(b => b.splitLate > 0).length, 8);
});
