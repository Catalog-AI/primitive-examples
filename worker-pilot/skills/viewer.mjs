import { choose, clients, guides, revision } from "./commands.mjs";

const byId = id => document.getElementById(id);
const examples = {
  "first-node-csv-worker": {
    summary: "Run a TypeScript calculation in a separate process. Find a saved request after a timeout and compare the input before another attempt.",
    question: "I closed my terminal after saving an invoice. How can I tell whether the job finished without submitting it again?",
    text: "Try a forecast across two terminals",
    link: "https://github.com/primitivesystemsdev/examples/blob/" + revision + "/docs/worker-after-restart.md",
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
};

const agent = byId("agent");
for (const client of clients) agent.add(new Option(client.label, client.id));

let lastCopy = 0;
function resetCopy() {
  for (const button of document.querySelectorAll("[data-copy]")) button.textContent = "Copy";
  byId("status").textContent = "";
  return ++lastCopy;
}
function render(event) {
  const guide = document.querySelector('input[name="guide"]:checked').value;
  const selected = choose(guide, agent.value);
  const example = examples[guide];
  resetCopy();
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
  for (const id of ["preview", "install", "list", "file"]) byId(id).textContent = selected[id];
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
window.addEventListener("hashchange", fromLink);
fromLink();
byId("setup").hidden = false;
byId("alternatives").hidden = true;
