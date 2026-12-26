import { choose } from "../../examples/worker-planner/placement.mjs";

const element = id => document.getElementById(id);
const example = element("example");
const report = {
  existingQueueMeetsDeadline: false,
  mayRunInRequest: false,
  mayRunInBrowser: false,
  sharedPrivateDisk: true,
  calculation: "standalone_typescript",
  jobSize: "small",
  data: "non_sensitive",
};
const fields = Object.keys(report);
const examples = {
  report,
  stateless: { ...report, sharedPrivateDisk: false },
  queue: { ...report, existingQueueMeetsDeadline: true },
  browser: { ...report, mayRunInBrowser: true, sharedPrivateDisk: false },
  private: { ...report, sharedPrivateDisk: false, data: "sensitive" },
  short: { ...report, mayRunInRequest: true },
};
const choices = {
  existing_queue: ["Reuse the queue", "Check your queue"],
  inline: ["Keep it in the request", "Check the request budget"],
  browser: ["Use a Web Worker", "Try a stock forecast"],
  local_worker: ["Run a local worker", "Try a local queue"],
  database_queue: ["Use a database queue", "Test job pickup"],
  compare_hosted: ["Compare two worker options", "Check the hosted limits"],
};

function refresh() {
  const facts = Object.fromEntries(fields.map(key => {
    const value = element(key).value;
    return [key, value === "true" ? true : value === "false" ? false : value];
  }));
  const { path, reason, nextCheck, guide } = choose(facts);
  const [title, label] = choices[path];
  element("verdict").textContent = title;
  element("reason").textContent = reason;
  element("check").textContent = nextCheck;
  element("guide").textContent = label;
  element("guide").href = guide;
  element("trial").hidden = path !== "compare_hosted";
  element("handoff").hidden = path !== "local_worker";
  element("summary").textContent = title;
  element("prompt").textContent = [
    "Where could this job run? If Worker Planner 1.1.0 is already connected, use only choose_worker_placement with these facts.",
    JSON.stringify(facts, null, 2),
    "Explain the tradeoffs and suggest one local check using synthetic data. Ask before making changes, installing anything or sending data elsewhere.",
  ].join("\n\n");
  // choose() accepted only fixed values, so this JSON cannot contain a single quote.
  element("terminal").textContent =
    `printf '%s\\n' '${JSON.stringify(facts)}' | npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.32.0 --where`;
  element("expected").textContent = path;
}

function showExample(key) {
  if (!Object.hasOwn(examples, key)) return;
  example.value = key;
  for (const field of fields) element(field).value = String(examples[key][field]);
  refresh();
}

// A link can carry a preset, never someone's answers.
function linkPreset(key) {
  try {
    const url = new URL(location.href);
    url.hash = key;
    history.replaceState(null, "", url);
  } catch {
    // An offline file may not have access to the History API.
  }
}

example.addEventListener("change", () => {
  showExample(example.value);
  linkPreset(example.value === "custom" ? "" : example.value);
});
for (const field of fields) {
  element(field).addEventListener("change", () => {
    example.value = "custom";
    linkPreset("");
    refresh();
  });
}
window.addEventListener("hashchange", () => showExample(location.hash.slice(1)));
const initial = location.hash.slice(1);
showExample(Object.hasOwn(examples, initial) ? initial : "report");
element("chooser").hidden = false;
