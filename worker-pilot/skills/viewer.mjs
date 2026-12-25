import { choose, clients, guides, revision } from "./commands.mjs";

const byId = id => document.getElementById(id);
// Published ZIPs and their digests. Update them together, separately from revision.
const examplesZip = {
  repo: "primitivesystemsdev/examples",
  commit: "ae46968be765a4577c1ed9eb2e9374cc815ded3f",
  tag: "skills-v1.27.0",
  version: "1.27.0",
};
const nextZip = {
  repo: "primitivesystemsdev/nextjs-background-jobs",
  commit: "0b067c9b052f55c4236d2bec45bda9f758e9cc48",
  tag: "first-nextjs-export-0b067c9b",
  version: "0b067c9b",
};
const zips = new Map([
  ["first-node-csv-worker", { ...examplesZip, sha: "f0bced0542f291f0625712224c7aaa01bb03dffa0029b85302343002b852b9e7" }],
  ["first-fastapi-worker", { ...examplesZip, sha: "ed75cac66829872b7878ae91e62d5cddfd227402cbaa2d8dbf3b0c82c94d2ce2" }],
  ["first-django-worker", { ...examplesZip, sha: "adbb6ed9093a3cec5f9608a2e8c6319ad8872909e1262af36ac6392f0b74c603" }],
  ["first-pydantic-ai-worker", { ...examplesZip, sha: "74617b8b61446c8b62a2ffd8af1f7131ada36c39670df08f3ab04fb86c54ce9c" }],
  ["first-nextjs-export", { ...nextZip, sha: "3993733fb3e73dcc691197bb28ae6b8c6bcc4a41883d819b0d176d29f6d222ae" }],
]);
const examples = {
  "first-node-csv-worker": {
    summary: "Save an invoice in VS Code, close the editor and let a separate process finish the calculation. You can also start with a TypeScript function from your app.",
    question: "I closed VS Code after saving an invoice. How can I check the job and get the result without submitting it again?",
    text: "Try an invoice in VS Code",
    link: "https://github.com/primitivesystemsdev/examples/blob/" + revision + "/examples/own-function/editor/README.md#use-github-cli",
  },
  "first-fastapi-worker": {
    summary: "Decide whether a FastAPI callback is enough. Save a request to SQLite when another process needs to finish it after a restart.",
    question: "My report needs to finish after the API restarts. What gets saved before the client sees 202? Check our current setup first.",
    text: "Compare two FastAPI apps after a restart",
    link: "https://primitivesystemsdev.github.io/examples/fastapi/",
  },
  "first-django-worker": {
    summary: "Check whether enqueue() still does the work inside the view. Use the existing task backend where possible and test what happens after a commit.",
    question: "My Django view calls enqueue() but still waits. Can you check the backend and when the work starts before we change the app?",
    text: "Follow a Django task through a commit",
    link: "https://github.com/primitivesystemsdev/examples/blob/" + revision + "/skills/first-django-worker/SKILL.md#if-the-view-still-waits",
  },
  "first-nextjs-export": {
    summary: "Check for a saved export after a lost HTTP reply. The starter includes an offline exercise where two workers take turns and leave one 4,107-byte CSV.",
    question: "The HTTP reply was lost after I requested an export. How can I check for the CSV before trying again? Look at our current setup first.",
    text: "Run the starter's offline CSV check",
    link: "https://github.com/primitivesystemsdev/nextjs-background-jobs/blob/0b067c9b052f55c4236d2bec45bda9f758e9cc48/README.md#offline-csv-check",
  },
  "first-pydantic-ai-worker": {
    summary: "Let a local worker finish an approved job after the chat closes. Read its saved status in a fresh chat, or resume a deferred call after approval without repeating a completed read.",
    question: "I approved a Pydantic AI tool call and closed the chat. How can a new chat check the saved job without running it again? Look at our current setup first.",
    text: "Review the Pydantic AI worker guide",
    link: "https://github.com/primitivesystemsdev/examples/blob/" + revision + "/skills/first-pydantic-ai-worker/SKILL.md",
  },
};

const agent = byId("agent");
for (const client of clients) agent.add(new Option(client.label, client.id));

let lastCopy = 0;
function resetCopy() {
  for (const button of document.querySelectorAll("[data-copy]")) button.textContent = "Copy";
  byId("status").textContent = "";
  return ++lastCopy;
}
const zipPick = byId("zip-pick");
const zipStatus = byId("zip-status");
let activeZip;
let lastCheck = 0;
function resetCheck() {
  zipPick.value = "";
  zipStatus.textContent = "";
  lastCheck++;
}
function render(event) {
  const guide = document.querySelector('input[name="guide"]:checked').value;
  const selected = choose(guide, agent.value);
  const example = examples[guide];
  resetCopy();
  resetCheck();
  byId("source").href = selected.source;
  const [, owner, name, , commit] = new URL(selected.source).pathname.split("/");
  byId("repository").textContent = owner + "/" + name;
  byId("commit").textContent = commit;
  // Keep the URL shareable without storing the choice or adding a history entry per click.
  const fragment = "#" + guide + "/" + agent.value;
  if (event?.type === "change" && location.protocol === "https:" && location.hash !== fragment) {
    try { history.replaceState(null, "", fragment); } catch { /* a sandbox may block changes */ }
  }
  byId("shared").hidden = !selected.file.startsWith(".agents/");
  byId("name").textContent = guide;
  byId("summary").textContent = example.summary;
  byId("fastapi-demo").hidden = guide !== "first-fastapi-worker";
  for (const id of ["preview", "install", "list", "file"]) byId(id).textContent = selected[id];
  const published = zips.get(guide);
  const zip = published?.commit === commit && published.repo === owner + "/" + name ? published : undefined;
  activeZip = zip;
  const zipLink = byId("zip-url");
  byId("zip").hidden = !zip;
  const filename = zip ? guide + "-" + zip.version + ".zip" : "";
  if (zip) zipLink.href = "https://github.com/" + zip.repo + "/releases/download/" + zip.tag + "/" + filename;
  else zipLink.removeAttribute("href");
  zipLink.textContent = filename;
  byId("zip-sha").textContent = zip?.sha ?? "";
  byId("zip-file").textContent = zip ? selected.file : "";
  byId("zip-check").textContent = zip ? "printf '%s  %s\\n' " + zip.sha + " " + filename + " | shasum -a 256 -c -" : "";
  byId("prompt").textContent = "“" + example.question + "”";
  byId("ask").textContent = agent.selectedOptions[0].text;
  byId("example").href = example.link;
  byId("example").textContent = example.text;
}

function fromLink() {
  const [guide, client] = location.hash.slice(1).split("/");
  const known = guides.some(g => g.id === guide);
  agent.value = known && clients.some(c => c.id === client) ? client : clients[0].id;
  for (const input of document.querySelectorAll('input[name="guide"]')) {
    input.checked = input.value === (known ? guide : guides[0].id);
  }
  render();
}
for (const { id, label } of guides) {
  const choice = document.createElement("label");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "guide";
  input.value = id;
  input.addEventListener("change", render);
  choice.append(input, label);
  byId("framework").append(choice);
}
agent.addEventListener("change", render);
for (const button of document.querySelectorAll("[data-copy]")) {
  const id = button.dataset.copy;
  button.addEventListener("click", async () => {
    const code = byId(id);
    const request = resetCopy();
    try {
      await navigator.clipboard.writeText(code.textContent);
      if (request !== lastCopy) return;
      button.textContent = "Copied";
      byId("status").textContent = "Copied the " + id + " command.";
    } catch {
      if (request !== lastCopy) return;
      button.textContent = "Copy manually";
      const selection = window.getSelection();
      selection?.selectAllChildren(code);
      byId("status").textContent = "Clipboard access is unavailable. Copy the " + id + " command manually.";
    }
  });
}
// Clear before the picker opens so choosing the same file again still fires change.
zipPick.addEventListener("click", resetCheck);
zipPick.addEventListener("change", async () => {
  const request = ++lastCheck;
  const file = zipPick.files?.[0];
  zipStatus.textContent = "";
  if (!file || !activeZip) return;
  // Published guide ZIPs are under 64 KiB. Check the size before reading.
  if (file.size >= 64 * 1024) {
    zipStatus.textContent = "This file is too large to be the guide ZIP. Choose the ZIP linked above.";
    return;
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    zipStatus.textContent = "This browser can’t check SHA-256 here. Use the terminal check below.";
    return;
  }
  try {
    const bytes = await file.arrayBuffer();
    if (request !== lastCheck) return;
    const digest = await subtle.digest("SHA-256", bytes);
    if (request !== lastCheck) return;
    const sha = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    zipStatus.textContent = sha === activeZip.sha
      ? "The SHA-256 matches. Review the files before copying the guide."
      : "The SHA-256 doesn’t match. Don’t open this file. Choose the ZIP linked above or download it again.";
  } catch {
    if (request !== lastCheck) return;
    zipStatus.textContent = "This file couldn’t be checked. Download the ZIP again or use the terminal check below.";
  }
});
window.addEventListener("hashchange", fromLink);
fromLink();
byId("setup").hidden = false;
byId("alternatives").hidden = true;
