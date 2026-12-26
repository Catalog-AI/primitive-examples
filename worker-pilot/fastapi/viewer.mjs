import { replayInvoice, replayStop } from "./restart.mjs";

const get = id => document.getElementById(id);
const pointsControl = document.querySelectorAll('input[name="point"]');
const action = get("action");
let point = "running";
let pickedUp = false;

function describe(id, run) {
  const ready = run.commits > 0;
  const label = ready ? "Answer saved" : run.known.request ? "Pending on disk" : "No record";
  get(id + "-state").textContent = label;
  get(id + "-state").dataset.tone = ready ? "done" : run.known.request ? "pending" : "lost";
  get(id + "-count").textContent =
    run.starts + (run.starts === 1 ? " start" : " starts") +
    " · " + run.commits + (run.commits === 1 ? " answer" : " answers");
}

function show() {
  const { callback, durable } = replayStop(point, pickedUp);
  get("traces").dataset.point = point;
  get("traces").dataset.finished = String(durable.pickedUp);
  describe("callback", callback);
  describe("disk", durable);
  if (durable.known.result) {
    action.textContent = "Try stopping earlier";
    get("outcome").textContent = "Both apps can read the answer. No job needs to run again.";
  } else if (durable.pickedUp) {
    action.textContent = "Rewind to restart";
    get("outcome").textContent = point === "running"
      ? "The worker repeated the calculation from the start. Two starts, one saved answer. The first app still has no record."
      : "The worker read the saved request and ran it once. The first app still has no record.";
  } else {
    action.textContent = "Finish the saved request";
    get("outcome").textContent = point === "running"
      ? "Both calculations stopped. Only the second app knows which request to finish."
      : "Neither calculation started. The second app can still pick up its request.";
  }
}

for (const input of pointsControl) {
  input.checked = input.value === point;
  input.addEventListener("change", () => {
    point = input.value;
    pickedUp = false;
    show();
  });
}
action.addEventListener("click", () => {
  if (point === "saved") {
    point = "running";
    for (const input of pointsControl) input.checked = input.value === point;
    pickedUp = false;
  } else {
    pickedUp = !pickedUp;
  }
  show();
});
show();
get("replay").hidden = false;

function showInvoice(choice) {
  const receipt = replayInvoice(choice);
  get("invoice-states").textContent =
    `Owner ${receipt.owner} · ${receipt.after} / Owner ${receipt.otherOwner} · ${receipt.otherAfter}`;
  get("invoice-summary").textContent = choice === "check"
    ? "Both requests are on disk. Check the original approval. No new POST is needed."
    : receipt.minimumInvoices === null
      ? "Owner 2 was first in line. Limiting a worker to one job still leaves owner 1 waiting."
      : "Owner 1 matched the payment with two invoices. Owner 2’s request is untouched.";
}

for (const input of document.querySelectorAll('input[name="invoice"]')) {
  input.checked = input.value === "check";
  input.addEventListener("change", () => showInvoice(input.value));
}
showInvoice("check");
get("invoice-replay").hidden = false;
