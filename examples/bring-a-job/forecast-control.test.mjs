import assert from "node:assert/strict";
import { test } from "node:test";
import { mountForecastControl } from "./forecast-control.mjs";

const answer = { trials: 1000, stockouts: 12, totalShortfall: 345 };
const matched = { status: "matched", result: answer };
const answerText = "Matched. Trials: 1000. Stockouts: 12. Total shortfall: 345.";
const unread = /^The status could not be read\. No answer is shown\./;
const settle = () => new Promise((resolve) => setImmediate(resolve));
const reply = (status, body, extra) => ({ status, redirected: false, json: async () => body, ...extra });

// Only the DOM features the control uses. HTML parsing is an error.
class FakeElement extends EventTarget {
  children = [];
  parent = null;
  textContent = "";
  attributes = new Map();
  constructor(tag, ownerDocument) {
    super();
    this.tag = tag;
    this.ownerDocument = ownerDocument;
  }
  set innerHTML(_) { throw new Error("Do not parse HTML"); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...nodes) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }
  click() { this.dispatchEvent(new Event("click")); }
}

function harness() {
  const view = new EventTarget();
  const document = { defaultView: view, createElement: (tag) => new FakeElement(tag, document) };
  const root = new FakeElement("div", document);
  const calls = [];
  const fetch = (url, options) => new Promise((resolve, reject) => {
    calls.push({ url, options, resolve, reject });
  });
  function mount(id = "demo-1", options = {}) {
    const destroy = mountForecastControl(root, { id, fetch, ...options });
    const [group] = root.children;
    const [button, output] = group.children;
    return { destroy, group, button, output };
  }
  async function check({ button }, response) {
    const before = calls.length;
    button.click();
    assert.equal(calls.length, before + 1);
    calls.at(-1).resolve(response);
    await settle();
  }
  return { root, view, calls, mount, check };
}

test("mounts an accessible control without a request", () => {
  const { calls, mount } = harness();
  const { group, button, output } = mount();
  assert.equal(calls.length, 0);
  assert.equal(group.getAttribute("role"), "group");
  assert.equal(group.getAttribute("aria-label"), "Saved forecast demo-1");
  assert.equal(button.tag, "button");
  assert.equal(button.type, "button");
  assert.equal(button.textContent, "Check saved forecast");
  assert.equal(output.getAttribute("role"), "status");
  assert.equal(output.textContent, "Not checked yet.");
});

test("sends one restricted GET per click and never polls", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, mount, check } = harness();
  const control = mount();
  await check(control, reply(200, matched));
  const { signal, ...options } = calls[0].options;
  assert.equal(calls[0].url, "/api/forecasts/demo-1");
  assert.deepEqual(options, {
    method: "GET", mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error",
  });
  assert.ok(signal instanceof AbortSignal);
  assert.equal(control.output.textContent, answerText);
  t.mock.timers.tick(3_600_000);
  await settle();
  assert.equal(calls.length, 1);
  assert.equal(control.output.textContent, answerText);
});

test("replaces an old answer with each documented status", async () => {
  for (const [code, status] of [
    [202, "pending"], [404, "missing"], [409, "prepared"], [409, "failed"],
    [409, "different"], [409, "unknown"], [503, "unverified"],
  ]) {
    const { calls, mount, check } = harness();
    const control = mount();
    await check(control, reply(200, matched));
    assert.equal(control.output.textContent, answerText);
    control.button.click();
    assert.equal(control.output.textContent, "Checking saved forecast…");
    calls[1].resolve(reply(code, { status }));
    await settle();
    const text = control.output.textContent;
    assert.ok(text.toLowerCase().startsWith(`${status}. `), text);
    assert.doesNotMatch(text, /\d|retry|submit|run again/i);
  }
});

test("accepts results at the route limits", async () => {
  const { mount, check } = harness();
  const control = mount();
  for (const [trials, stockouts, totalShortfall] of [
    [1, 0, 0], [1, 1, 1], [1, 1, 600], [1_000_000, 1_000_000, 600_000_000],
  ]) {
    await check(control, reply(200, { status: "matched", result: { trials, stockouts, totalShortfall } }));
    assert.equal(control.output.textContent,
      `Matched. Trials: ${trials}. Stockouts: ${stockouts}. Total shortfall: ${totalShortfall}.`);
  }
});

test("rejects replies outside the route contract", async () => {
  const withResult = (change) => [200, { status: "matched", result: { ...answer, ...change } }];
  for (const [code, body] of [
    [200, null], [200, []], [200, "matched"], [200, {}], [200, { status: "matched" }],
    [201, matched], [202, matched], [409, matched], [503, matched],
    [200, { ...matched, note: "extra" }], [200, { status: "matched", result: null }],
    [200, { status: "pending" }], [409, { status: "pending" }], [202, { status: "failed" }],
    [202, { status: "pending", result: answer }], [503, { status: "unverified", result: answer }],
    [401, { status: "missing" }], [500, { status: "error" }], [200, { status: "constructor" }],
    [200, { status: "<img src=x onerror=alert(1)>" }],
    withResult({ note: 1 }), withResult({ trials: undefined }), withResult({ trials: "1000" }),
    withResult({ trials: 0 }), withResult({ trials: 1_000_001 }), withResult({ trials: 11 }),
    withResult({ stockouts: -1 }), withResult({ stockouts: 1.5 }), withResult({ stockouts: 0 }),
    withResult({ totalShortfall: 11 }), withResult({ totalShortfall: 7201 }),
    withResult({ totalShortfall: "<b>345</b>" }),
  ]) {
    const { mount, check } = harness();
    const control = mount();
    await check(control, reply(code, body));
    assert.match(control.output.textContent, unread, `${code} ${JSON.stringify(body)}`);
    assert.doesNotMatch(control.output.textContent, /\d|[<>]/);
  }
});

test("hides errors, redirects and invalid JSON, then waits for the user", async () => {
  for (const finish of [
    (call) => call.reject(new TypeError("private network detail")),
    (call) => call.resolve(reply(200, matched, { redirected: true })),
    (call) => call.resolve(reply(200, null, { json: async () => { throw new SyntaxError("private body"); } })),
  ]) {
    const { calls, mount, check } = harness();
    const control = mount();
    await check(control, reply(200, matched));
    control.button.click();
    finish(calls[1]);
    await settle();
    assert.match(control.output.textContent, unread);
    assert.doesNotMatch(control.output.textContent, /private|\d/);
    assert.equal(control.button.getAttribute("aria-disabled"), "false");
    assert.equal(calls.length, 2);
  }
});

test("bounds a stalled request or body even if abort is ignored", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stalledBody of [false, true]) {
    const { calls, mount } = harness();
    const { button, output } = mount("demo-1", { timeoutMs: 50 });
    let finishBody;
    const body = new Promise((resolve) => { finishBody = resolve; });
    button.click();
    if (stalledBody) calls[0].resolve(reply(200, null, { json: () => body }));
    await settle();
    t.mock.timers.tick(49);
    await settle();
    assert.equal(output.textContent, "Checking saved forecast…");
    t.mock.timers.tick(1);
    await settle();
    assert.equal(calls[0].options.signal.aborted, true);
    assert.match(output.textContent, unread);
    if (stalledBody) finishBody(matched);
    else calls[0].resolve(reply(200, matched));
    await settle();
    assert.match(output.textContent, unread);
    assert.equal(calls.length, 1);
  }
});

test("ignores duplicate clicks until the check finishes", async () => {
  const { calls, mount, check } = harness();
  const control = mount();
  control.button.click();
  control.button.click();
  assert.equal(control.button.getAttribute("aria-disabled"), "true");
  assert.equal(calls.length, 1);
  calls[0].resolve(reply(202, { status: "pending" }));
  await settle();
  assert.equal(calls.length, 1);
  assert.equal(control.button.getAttribute("aria-disabled"), "false");
  await check(control, reply(200, matched));
  assert.equal(control.output.textContent, answerText);
});

test("cleanup aborts, clears and ignores a late reply or click", async () => {
  const { root, calls, mount } = harness();
  const { destroy, button, output } = mount();
  button.click();
  destroy();
  assert.equal(calls[0].options.signal.aborted, true);
  assert.equal(root.children.length, 0);
  calls[0].resolve(reply(200, matched));
  await settle();
  button.click();
  destroy();
  assert.equal(output.textContent, "Not checked yet.");
  assert.equal(calls.length, 1);
});

test("an old reply cannot reach the next ID or account", async () => {
  // The same ID stands for an account change. The other ID stands for a new forecast.
  for (const nextId of ["demo-1", "demo-2"]) {
    for (const cleanFirst of [true, false]) {
      const { root, calls, mount } = harness();
      const old = mount("demo-1");
      old.button.click();
      if (cleanFirst) old.destroy();
      const next = mount(nextId);
      next.button.click();
      calls[0].resolve(reply(200, matched));
      await settle();
      assert.equal(next.output.textContent, "Checking saved forecast…");
      calls[1].resolve(reply(404, { status: "missing" }));
      await settle();
      assert.equal(calls[1].url, `/api/forecasts/${nextId}`);
      assert.match(next.output.textContent, /^Missing\. /);
      old.destroy();
      assert.deepEqual(root.children, [next.group]);
    }
  }
});

test("leaving the page clears an answer and drops an active check", async () => {
  const { view, calls, mount, check } = harness();
  const control = mount();
  await check(control, reply(200, matched));
  view.dispatchEvent(new Event("pagehide"));
  assert.equal(control.output.textContent, "Not checked yet.");
  control.button.click();
  view.dispatchEvent(new Event("pagehide"));
  assert.equal(calls[1].options.signal.aborted, true);
  calls[1].resolve(reply(200, matched));
  await settle();
  assert.equal(control.output.textContent, "Not checked yet.");
  assert.equal(control.button.getAttribute("aria-disabled"), "false");
});

test("rejects bad options and removes the previous control", () => {
  for (const [id, options] of [
    ...[undefined, null, 1, "", "-a", "a/b", "../a", "a?b", "a\n", "a".repeat(65)].map((id) => [id, {}]),
    ...[0, 60_001, 1.5, Infinity, NaN, "50"].map((timeoutMs) => ["demo-1", { timeoutMs }]),
  ]) {
    const { root, calls, mount } = harness();
    mount();
    assert.throws(() => mountForecastControl(root, { id, ...options }), TypeError);
    assert.equal(root.children.length, 0);
    assert.equal(calls.length, 0);
  }
});
