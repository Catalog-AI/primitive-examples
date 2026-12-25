import assert from "node:assert/strict";
import test from "node:test";
import { drawDemand } from "./chart.mjs";
import { evaluate, simulate } from "./demand.mjs";

const COORDINATES = { rect: ["x", "y", "width", "height"], line: ["x1", "y1", "x2", "y2"], text: ["x", "y"] };
const histogram = simulate();
const monthsBetween = (low, high) => histogram.slice(low, high + 1).reduce((sum, count) => sum + count, 0);
const total = monthsBetween(0, 600);
const { threshold: target95 } = evaluate(histogram, 300, 95);
const charted = demand => demand >= 150 && demand <= 450;
const near = (actual, expected, message) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: got ${actual}, expected ${expected}`);

class FakeElement {
  attributes = {}; children = []; textContent = "";
  constructor(name, ownerDocument) { Object.assign(this, { name, ownerDocument }); }
  get id() { return this.attributes.id ?? ""; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  replaceChildren(...nodes) { this.children = nodes; }
}
const fakeDocument = { createElementNS(namespace, name) {
  assert.equal(namespace, "http://www.w3.org/2000/svg");
  return new FakeElement(name, fakeDocument);
} };

// Draws the chart, then reads it back using only its own axis labels and lines.
function draw(stock, threshold = target95, svg = new FakeElement("svg", fakeDocument)) {
  drawDemand(svg, histogram, stock, threshold);
  const shapes = name => svg.children.filter(node => node.name === name).map(({ attributes, textContent }) => ({
    ...attributes, textContent, ...Object.fromEntries(COORDINATES[name].map(key => [key, Number(attributes[key])])),
  }));
  const [rects, lines, texts] = ["rect", "line", "text"].map(shapes);
  const viewBox = svg.attributes.viewBox.split(" ").map(Number);
  const background = rects.find(rect => rect.width === viewBox[2]);
  const levels = lines.filter(line => line.y1 === line.y2).map(line => line.y1);
  const base = Math.max(...levels), plotHeight = base - Math.min(...levels);
  const topPercent = Math.max(...texts.filter(text => text.textContent.endsWith("%")).map(text => parseFloat(text.textContent)));
  const tickX = demand => texts.find(text => text.textContent === String(demand)).x;
  const xOf = demand => tickX(150) + (demand - 150) / 300 * (tickX(450) - tickX(150));
  const bars = rects.filter(rect => rect !== background);
  return {
    svg, rects, lines, texts, viewBox, base, bars, xOf,
    heightOf: months => months / total * 100 / topPercent * plotHeight,
    barsAt: demand => bars.filter(bar => bar.x < xOf(demand) && xOf(demand) < bar.x + bar.width),
    // Background-coloured lines are only halos, so they do not count as markers.
    markers: lines.filter(line => line.x1 === line.x2 && Math.abs(line.y2 - line.y1) > plotHeight / 2 && line.stroke !== background.fill),
  };
}

test("the bin crossing stock 300 stacks its exact covered and uncovered shares", () => {
  const coveredBy = stock => evaluate(histogram, stock, 95).covered;
  const covered = coveredBy(300) - coveredBy(297), short = coveredBy(302) - coveredBy(300);
  const { base, barsAt } = draw(300);
  const [lower, upper, ...others] = barsAt(300).sort((a, b) => b.y - a.y);
  assert.ok(covered > 0 && short > 0 && upper && others.length === 0, "two portions");
  near(lower.height / upper.height, covered / short, "height ratio");
  near(lower.y + lower.height, base, "covered part sits on the axis");
  near(upper.y + upper.height, lower.y, "uncovered part sits on the covered part");
});

test("every bin matches its counts at stock 0, 300 and 600", () => {
  const fillsAt = stock => [...new Set(draw(stock).bars.map(bar => bar.fill))];
  const [coveredFills, shortFills] = [fillsAt(600), fillsAt(0)];
  assert.equal(new Set([...coveredFills, ...shortFills]).size, 2, "one distinct fill per outcome");
  for (const stock of [0, 300, 600]) {
    const { barsAt, heightOf } = draw(stock);
    for (let center = 150; center <= 450; center += 5) {
      const height = fill => barsAt(center).filter(bar => bar.fill === fill).reduce((sum, bar) => sum + bar.height, 0);
      near(height(coveredFills[0]), heightOf(monthsBetween(center - 2, Math.min(center + 2, stock))), `covered ${center} at ${stock}`);
      near(height(shortFills[0]), heightOf(monthsBetween(Math.max(center - 2, stock + 1), center + 2)), `uncovered ${center} at ${stock}`);
    }
  }
});

test("markers sit at stock and target, and only inside the charted range", () => {
  assert.ok(charted(target95) && monthsBetween(0, target95) >= total * 0.95 && monthsBetween(0, target95 - 1) < total * 0.95);
  for (const [stock, target] of [[300, target95], [0, target95], [600, target95], [150, 450], [300, 149], [149, 451], [300, 300]]) {
    const { markers, xOf } = draw(stock, target);
    // Solid is drawn first, so it shows through the dashes when the two coincide.
    const expected = [[stock, false], [target, true]].filter(([demand]) => charted(demand));
    assert.deepEqual(markers.map(line => "stroke-dasharray" in line), expected.map(([, dashed]) => dashed), `${stock}, ${target}`);
    expected.forEach(([demand], i) => near(markers[i].x1, xOf(demand), `marker for ${demand}`));
    assert.equal(new Set(markers.map(line => line.stroke)).size, markers.length);
  }
});

test("shapes stay in view and the accessible text reports the real numbers", () => {
  for (const stock of [0, 300, 600]) {
    const { svg, rects, lines, texts, viewBox: [left, top, width, height] } = draw(stock);
    const points = [
      ...rects.flatMap(rect => [[rect.x, rect.y], [rect.x + rect.width, rect.y + rect.height]]),
      ...lines.flatMap(line => [[line.x1, line.y1], [line.x2, line.y2]]),
      ...texts.map(text => [text.x, text.y]),
    ];
    const outside = points.filter(([x, y]) => !(x >= left && x <= left + width && y >= top && y <= top + height));
    assert.deepEqual(outside, [], `points outside the view at ${stock}`);
    assert.ok(rects.every(rect => rect.width > 0 && rect.height > 0));

    const [titles, descs] = ["aria-labelledby", "aria-describedby"].map(key =>
      svg.children.filter(node => node.id && node.id === svg.attributes[key]));
    assert.deepEqual([svg.attributes.role, titles.map(node => node.name), descs.map(node => node.name)], ["img", ["title"], ["desc"]]);
    assert.ok(titles[0].textContent.trim());
    const numbers = descs[0].textContent.match(/\d[\d,]*/g).map(text => Number(text.replaceAll(",", "")));
    const { covered, stockouts } = evaluate(histogram, stock, 95);
    for (const value of [total, covered, stockouts, ...[stock, target95].filter(charted)]) assert.ok(numbers.includes(value), `${value} in description`);
  }
});

test("drawing again leaves nothing from the previous chart", () => {
  const snapshot = svg => svg.children.map(({ name, attributes, textContent }) => ({ name, attributes, textContent }));
  const { svg } = draw(300);
  draw(600, 451, svg);
  assert.deepEqual(snapshot(svg), snapshot(draw(600, 451).svg));
});
