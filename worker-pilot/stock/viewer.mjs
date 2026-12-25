import { simulate, evaluate } from "./demand.mjs";
import { drawDemand } from "./chart.mjs";

const byId = id => document.getElementById(id);
const stockInput = byId("stock");
const targetInput = byId("target");
const command = byId("command").textContent;
const save = byId("save").textContent;
const months = simulate();
const trials = months.reduce((total, count) => total + count, 0);
const share = count => (100 * count / trials).toFixed(3) + "%";

let minimum;
function render() {
  const stock = Number(stockInput.value);
  const target = Number(targetInput.value);
  const { stockouts, totalShortfall, threshold, priorCovered, atThreshold } =
    evaluate(months, stock, target);

  const units = stock === 1 ? "1 unit" : `${stock} units`;
  byId("units").textContent = units;
  stockInput.setAttribute("aria-valuetext", units);
  minimum = threshold;
  byId("minimum").textContent = threshold;
  byId("why").textContent =
    `${threshold} units cover ${share(atThreshold)} of months. One fewer covers ${share(priorCovered)}.`;
  byId("use").textContent = `Try ${threshold} units`;
  const shortages = stockouts === 1 ? "1 month" : `${stockouts.toLocaleString("en-US")} months`;
  byId("summary").textContent =
    `With ${units} the shop runs short in ${shortages} out of 100,000.`;
  byId("current").hidden = stock < 150 || stock > 450;
  byId("current").textContent = `Stock ${stock}`;
  byId("goal").textContent = `Minimum ${threshold}`;
  drawDemand(byId("histogram"), months, stock, threshold);

  byId("amount").textContent = units;
  byId("selected").textContent = units;
  byId("save").textContent = save.replace('"stock":300', `"stock":${stock}`);
  byId("command").textContent = command.replace("stock:300", `stock:${stock}`);
  byId("result").textContent = JSON.stringify({ trials, stockouts, totalShortfall });
}

stockInput.addEventListener("input", render);
targetInput.addEventListener("change", render);
byId("use").addEventListener("click", () => {
  stockInput.value = String(minimum);
  render();
});
byId("reset").addEventListener("click", () => {
  stockInput.value = "300";
  targetInput.value = "95";
  render();
});

render();
byId("try").hidden = false;
