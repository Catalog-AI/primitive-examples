const SVG_NS = "http://www.w3.org/2000/svg";
const CAP_LIMIT = 64; // Largest maxWorkers the input contract accepts.
const DETAIL_TEXT = ["deadline-value", "cap", "selected", "late", "p95-wait", "worst-total", "verdict"];

const plural = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

// Exact to the millisecond, so a near miss never looks equal to the deadline.
function duration(ms) {
  if (ms < 1000) return `${ms} ms`;
  const h = Math.floor(ms / 3600000);
  const min = Math.floor((ms % 3600000) / 60000);
  const s = (ms % 60000) / 1000;
  return [h && `${h} h`, min && `${min} min`, s && `${s} s`].filter(Boolean).join(" ");
}

function answer({ deadlineMs, maxWorkers, count, lateEvenWithoutWaiting, firstOnTimeSlots, comparisons }) {
  const deadline = duration(deadlineMs);
  const jobs = plural(count, "job");
  if (lateEvenWithoutWaiting > 0) {
    return ["No worker count meets the deadline",
      `Run time alone exceeds the ${deadline} deadline for ${lateEvenWithoutWaiting} of ${jobs}, so adding workers cannot fix it.`];
  }
  if (firstOnTimeSlots === null) {
    const { late } = comparisons[maxWorkers - 1];
    return [`More than ${plural(maxWorkers, "worker")} needed`,
      `Every job fits the ${deadline} deadline without waiting, but queueing makes ${late} of ${jobs} late at the cap.${maxWorkers < CAP_LIMIT ? " Try a higher cap." : ""}`];
  }
  return [`At least ${plural(firstOnTimeSlots, "worker")} needed`,
    `All ${jobs} finish within ${deadline} of arrival at that count. Tested up to ${plural(maxWorkers, "worker")}.`];
}

function verdict(worstMs, deadlineMs) {
  const deadline = `the ${duration(deadlineMs)} deadline`;
  if (worstMs === deadlineMs) return `Worst total is exactly at ${deadline}, which counts as on time.`;
  return `Worst total is ${duration(Math.abs(worstMs - deadlineMs))} ${worstMs < deadlineMs ? "inside" : "past"} ${deadline}.`;
}

export function createView(document) {
  const at = (id) => document.getElementById(id);
  const write = (id, text) => { at(id).textContent = text; };
  const range = at("range");
  let plan = null;
  let bars = [];

  function inspect(slots) {
    const item = plan.comparisons[slots - 1];
    const wait = duration(item.p95WaitMs);
    const worst = duration(item.maxTotalMs);
    write("selected", `With ${plural(slots, "worker")}`);
    write("late", `${item.late} / ${plan.count}`);
    write("p95-wait", wait);
    write("worst-total", worst);
    write("verdict", verdict(item.maxTotalMs, plan.deadlineMs));
    // The slider announces this itself, so the details are not a live region.
    range.setAttribute("aria-valuetext",
      `${plural(slots, "worker")}, ${item.late} of ${plural(plan.count, "job")} late, p95 wait ${wait}, worst total ${worst}`);
    bars.forEach((bar, i) => {
      const state = plan.comparisons[i].late ? "late" : "ok";
      bar.setAttribute("class", i === slots - 1 ? `${state} selected` : state);
    });
  }

  function draw() {
    const { comparisons, deadlineMs, maxWorkers } = plan;
    const top = Math.max(deadlineMs, ...comparisons.map((item) => item.maxTotalMs));
    const y = (ms) => `${Math.min(99, 100 - (96 * ms) / top)}%`;
    const step = 100 / Math.max(1, maxWorkers - 1);
    bars = comparisons.map((item, i) => {
      const bar = document.createElementNS(SVG_NS, "line");
      const attributes = { x1: `${i * step}%`, x2: `${i * step}%`, y1: "100%", y2: y(item.maxTotalMs),
        "stroke-width": Math.min(20, 200 / maxWorkers) };
      for (const [name, value] of Object.entries(attributes)) bar.setAttribute(name, String(value));
      return bar;
    });
    at("bars").replaceChildren(...bars);
    at("deadline").setAttribute("y", y(deadlineMs));
    at("chart").setAttribute("aria-label",
      `Worst total time is ${duration(comparisons[0].maxTotalMs)} with 1 worker, ${duration(comparisons[maxWorkers - 1].maxTotalMs)} at the cap of ${maxWorkers}. The deadline is ${duration(deadlineMs)}.`);
  }

  function setRange(max, value) {
    range.setAttribute("max", String(max)); // Before value, which clamps to it.
    range.value = String(value);
    range.disabled = max === 1;
  }

  function setStatus(source, headline, reason) {
    at("status").setAttribute("data-state", source ? "ready" : "waiting");
    write("source", source);
    write("headline", headline);
    write("reason", reason);
    at("source").hidden = at("reason").hidden = at("detail").hidden = !source;
  }

  range.addEventListener("input", () => { if (plan) inspect(Number(range.value)); });

  return {
    show(result) {
      plan = result;
      const slots = plan.firstOnTimeSlots ?? plan.maxWorkers;
      setRange(plan.maxWorkers, slots);
      write("deadline-value", duration(plan.deadlineMs));
      write("cap", String(plan.maxWorkers));
      draw();
      inspect(slots);
      setStatus(plan.source === "example" ? "Example" : "Your timings", ...answer(plan));
    },
    clear(message) {
      plan = null;
      bars = [];
      setStatus("", message, "");
      for (const id of DETAIL_TEXT) write(id, "");
      at("bars").replaceChildren();
      at("chart").removeAttribute("aria-label");
      range.removeAttribute("aria-valuetext");
      setRange(1, 1);
    },
  };
}
