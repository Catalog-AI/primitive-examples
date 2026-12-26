import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { mountExportButton } from "./export-button.mjs";

const key = "november";
const month = "2026-11";
const receipt = { status: "succeeded", month, rows: 100_000, bytes: 2_377_880, sha256: "a".repeat(64) };
const ready = () => Response.json(receipt);
const pending = () => Response.json({ status: "pending", month });
const accepted = () => Response.json({ status: "pending", month }, { status: 202 });
const reply = (status, headers) => new Response(null, { status, headers });
const lost = () => new TypeError("Failed to fetch");

// Only the DOM features the adapter needs. Events use Node's EventTarget.
class FakeElement extends EventTarget {
  children = [];
  parent = null;
  textContent = "";
  disabled = false;
  ownerDocument = { createElement: (tag) => new FakeElement(tag) };
  constructor(tagName) { super(); this.tagName = tagName; }
  set innerHTML(value) { throw new Error("innerHTML is not allowed"); }
  append(...elements) {
    for (const element of elements) {
      element.remove();
      element.parent = this;
      this.children.push(element);
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }
  click() {
    assert.notEqual(this.tagName, "a", "The adapter must not start a download");
    if (this.disabled) return;
    this.dispatchEvent(new Event("click"));
    if (this.type === "submit") submit(this.parent);
  }
}

function submit(form) {
  const event = new Event("submit", { cancelable: true });
  form.dispatchEvent(event);
  assert(event.defaultPrevented, "The browser would navigate");
}

// Serve the replies in order and record every request.
function mount(replies = [], options = {}) {
  const calls = [];
  const form = new FakeElement("form");
  const dispose = mountExportButton(form, {
    key, month,
    fetch: async (path, init) => {
      calls.push({ path, ...init });
      const next = replies[calls.length - 1];
      if (next instanceof Error) throw next;
      return typeof next === "function" ? next(init) : next;
    },
    sleep: async () => {},
    ...options,
  });
  const [start, check, status] = form.children;
  return {
    form, start, check, status, calls, dispose,
    methods: () => calls.map((call) => call.method),
    link: () => form.children.find((element) => element.tagName === "a"),
    idle: async () => { while (check.disabled) await setImmediate(); },
  };
}

test("mounting shows two controls and sends nothing", async () => {
  const page = mount();
  await setImmediate();
  assert.deepEqual([page.start.type, page.check.type], ["submit", "button"]);
  assert.deepEqual([page.start.disabled, page.check.disabled], [false, false]);
  assert.equal(page.link(), undefined);
  assert.deepEqual(page.calls, []);
});

test("one submission sends one PUT, then reads until the file is ready", { timeout: 5_000 }, async () => {
  const page = mount([accepted(), pending(), ready()]);
  page.start.click();
  assert.equal(page.link(), undefined);
  await page.idle();
  assert.deepEqual(page.methods(), ["PUT", "GET", "GET"]);
  assert(page.calls.every((call) => call.path === "/exports/november"));
  const { signal, ...put } = page.calls[0];
  assert(signal instanceof AbortSignal);
  assert.deepEqual(put, {
    path: "/exports/november", method: "PUT", credentials: "same-origin", redirect: "error",
    cache: "no-store", headers: { "Content-Type": "application/json" }, body: '{"month":"2026-11"}',
  });
  assert.equal(page.link().href, "/exports/november/file");
  assert.equal(page.link().textContent, "Download CSV (100,000 rows)");
  submit(page.form);
  assert.equal(page.calls.length, 3);
  assert.equal(page.start.disabled, true);
});

test("simultaneous clicks share one request", { timeout: 5_000 }, async () => {
  const page = mount([accepted(), ready()]);
  page.start.click();
  page.start.click();
  submit(page.form); // Bypass the disabled buttons too.
  page.check.dispatchEvent(new Event("click"));
  await page.idle();
  assert.deepEqual(page.methods(), ["PUT", "GET"]);
});

test("a lost reply is resolved with GET", { timeout: 5_000 }, async () => {
  const page = mount([lost(), ready()]);
  page.start.click();
  await page.idle();
  assert.deepEqual(page.methods(), ["PUT", "GET"]);
  assert.equal(page.link().href, "/exports/november/file");
});

test("a stalled submission times out and is resolved with GET", { timeout: 5_000 }, async () => {
  const stalled = ({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  const page = mount([stalled, ready()], { submitTimeoutMs: 20 });
  page.start.click();
  await page.idle();
  assert.deepEqual(page.methods(), ["PUT", "GET"]);
  assert(page.link());
});

test("only a missing export can be submitted again, with the same key and month", { timeout: 5_000 }, async () => {
  const page = mount([lost(), lost(), reply(404), accepted(), ready()]);
  page.start.click();
  await page.idle();
  assert.equal(page.start.disabled, true); // Still unknown.
  submit(page.form);
  assert.deepEqual(page.methods(), ["PUT", "GET"]);

  page.check.click();
  await page.idle();
  assert.equal(page.start.disabled, false);
  assert.deepEqual(page.methods(), ["PUT", "GET", "GET"]);
  assert.match(page.status.textContent, /Starting again may create new work/);

  page.start.click();
  await page.idle();
  assert.deepEqual(page.methods(), ["PUT", "GET", "GET", "PUT", "GET"]);
  const { signal: first, ...original } = page.calls[0];
  const { signal: second, ...repeat } = page.calls[3];
  assert.deepEqual(repeat, original);
  assert(page.link());
});

test("after a refresh, checking finds the export without a PUT", { timeout: 5_000 }, async () => {
  const before = mount([accepted(), () => new Promise(() => {})]);
  before.start.click();
  while (before.calls.length < 2) await setImmediate();
  before.dispose();

  const after = mount([pending(), ready()]);
  assert.deepEqual(after.calls, []);
  after.check.click();
  await after.idle();
  assert.deepEqual(after.methods(), ["GET", "GET"]);
  assert(after.link());
  assert.equal(after.start.disabled, true);
});

test("a lost status check after refresh leaves only Check status enabled", { timeout: 5_000 }, async () => {
  const page = mount([lost(), ready()]);
  page.check.click();
  await page.idle();
  assert.equal(page.start.disabled, true);
  assert.equal(page.check.disabled, false);
  submit(page.form);
  page.check.click();
  await page.idle();
  assert.deepEqual(page.methods(), ["GET", "GET"]);
  assert(page.link());
});

test("an unsuccessful reply is never submitted again", { timeout: 5_000 }, async () => {
  for (const [put, get, message] of [
    [reply(401), reply(401), /Sign in again/],
    [reply(403), reply(403), /access is restored/],
    [reply(409), Response.json({ ...receipt, month: "2026-12" }), /different month/],
    [reply(500), reply(500), /unexpected-status/],
  ]) {
    const page = mount([put, get]);
    page.start.click();
    await page.idle();
    submit(page.form);
    assert.deepEqual(page.methods(), ["PUT", "GET"]);
    assert.match(page.status.textContent, message);
    assert.equal(page.start.disabled, true);
    assert.equal(page.link(), undefined);
  }
});

test("Retry-After holds back the next read", { timeout: 5_000 }, async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const page = mount([reply(503, { "Retry-After": "7" }), reply(503, { "Retry-After": "3600" })]);
  page.start.click();
  await page.idle();
  assert.match(page.status.textContent, /in 7 s/);
  now = 6_999;
  page.check.click();
  assert.deepEqual(page.methods(), ["PUT"]);

  now = 7_000;
  page.check.click();
  await page.idle();
  assert.deepEqual(page.methods(), ["PUT", "GET"]);
  assert.match(page.status.textContent, /in 3600 s/);
  now = 3_606_999;
  page.check.click();
  assert.equal(page.calls.length, 2);
});

test("Retry-After on a submission accepts an HTTP date", { timeout: 5_000 }, async () => {
  const page = mount([reply(503, { "Retry-After": new Date(Date.now() + 20_000).toUTCString() })]);
  page.start.click();
  await page.idle();
  assert.match(page.status.textContent, /in (1\d|20) s/);
  page.check.click();
  assert.deepEqual(page.methods(), ["PUT"]);
});

test("an invalid receipt removes the earlier link", { timeout: 5_000 }, async () => {
  const page = mount([ready(), Response.json({ ...receipt, sha256: "abc" })]);
  page.check.click();
  await page.idle();
  assert(page.link());
  page.check.click();
  assert.equal(page.link(), undefined);
  await page.idle();
  assert.equal(page.link(), undefined);
  assert.match(page.status.textContent, /malformed-response/);
});

test("disposal cancels the request and ignores a late reply", { timeout: 5_000 }, async () => {
  for (const methods of [["PUT"], ["PUT", "GET"]]) {
    // This reply ignores the abort and arrives anyway.
    const late = Promise.withResolvers();
    const page = mount([...(methods.length === 2 ? [accepted()] : []), () => late.promise]);
    page.start.click();
    while (page.calls.length < methods.length) await setImmediate();
    const text = page.status.textContent;
    page.dispose();
    assert.equal(page.calls.at(-1).signal.aborted, true);
    late.resolve(ready());
    for (let turn = 0; turn < 5; turn++) await setImmediate();

    page.form.dispatchEvent(new Event("submit"));
    page.check.dispatchEvent(new Event("click"));
    assert.deepEqual(page.methods(), methods);
    assert.equal(page.status.textContent, text);
    assert.deepEqual(page.form.children, []);
  }
});

test("invalid input fails before adding controls", () => {
  for (const submitTimeoutMs of [0, -1, Infinity, 2 ** 31]) {
    assert.throws(() => mountExportButton(new FakeElement("form"), { key, month, submitTimeoutMs }), RangeError);
  }
  for (const input of [{ key: "../admin" }, { key: undefined }, { month: "2026-13" }, { month: undefined }]) {
    const form = new FakeElement("form");
    assert.throws(() => mountExportButton(form, { key, month, ...input }), TypeError);
    assert.deepEqual(form.children, []);
  }
});
