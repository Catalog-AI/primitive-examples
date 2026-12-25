export function drawDemand(svg, histogram, stock, threshold) {
  const doc = svg.ownerDocument;
  const left = 66, right = 640, top = 18, base = 226;
  const min = 150, max = 450, binSize = 5, half = 2;

  // Bins are centred on 150, 155, ... 450, so the axis spans 147.5 to 452.5.
  const unit = (right - left) / (max - min + binSize);
  const xAt = demand => left + (demand - min + binSize / 2) * unit;
  const inRange = value => value >= min && value <= max;
  const format = value => value.toLocaleString("en-US");

  const make = (name, attributes, text) => {
    const node = doc.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const line = (x1, y1, x2, y2, stroke, width, extra = {}) =>
    make("line", { x1, y1, x2, y2, stroke, "stroke-width": width, ...extra });
  const label = (x, y, anchor, text) => make("text", {
    x, y, "text-anchor": anchor, fill: "#42545d",
    "font-family": "system-ui, sans-serif", "font-size": 22,
  }, text);

  let total = 0, coveredTotal = 0;
  histogram.forEach((count, demand) => {
    total += count;
    if (demand <= stock) coveredTotal += count;
  });

  const bins = [];
  for (let center = min; center <= max; center += binSize) {
    let covered = 0, short = 0;
    for (let demand = center - half; demand <= center + half; demand++) {
      if (demand <= stock) covered += histogram[demand];
      else short += histogram[demand];
    }
    bins.push({ center, covered, short });
  }

  // Choose a 1, 2 or 5 based step that needs at most four intervals.
  const share = count => total ? count / total * 100 : 0;
  const peak = Math.max(...bins.map(bin => share(bin.covered + bin.short))) || 1;
  const power = 10 ** Math.floor(Math.log10(peak / 4));
  const step = [1, 2, 5, 10].find(factor => factor * power >= peak / 4) * power;
  const intervals = Math.ceil(peak / step - 1e-9);
  const heightOf = count => share(count) / (step * intervals) * (base - top);

  const prefix = svg.id || "demand-chart";
  const stockText = inRange(stock)
    ? `Current stock is ${stock} units, marked by a solid line.`
    : "Current stock is outside the charted range and has no marker.";
  const targetText = inRange(threshold)
    ? `The target minimum is ${threshold} units, marked by a dashed line.`
    : "The target minimum is outside the charted range and has no marker.";
  const nodes = [
    make("title", { id: `${prefix}-title` }, "Distribution of monthly demand"),
    make("desc", { id: `${prefix}-desc` },
      `Bars show the share of all months in ${binSize}-unit demand groups, from ${min} to ${max} units. ` +
      `Demand is at or below current stock in ${format(coveredTotal)} of ${format(total)} months ` +
      `and above it in ${format(total - coveredTotal)}. ${stockText} ${targetText}`),
    make("rect", { x: 0, y: 0, width: 660, height: 268, fill: "#fffefa" }),
  ];

  for (let i = 0; i <= intervals; i++) {
    const y = base - (base - top) * i / intervals;
    if (i) nodes.push(line(left, y, right, y, "#dfddd4", 1));
    nodes.push(label(left - 8, y + 8, "end", `${Number((step * i).toFixed(6))}%`));
  }

  // Stack each bin by count, so a bin containing the stock level stays exact.
  for (const { center, covered, short } of bins) {
    const x = xAt(center - binSize / 2) + 0.7, width = binSize * unit - 1.4;
    const coveredHeight = heightOf(covered), shortHeight = heightOf(short);
    if (covered) nodes.push(make("rect", {
      x, y: base - coveredHeight, width, height: coveredHeight, fill: "#087665",
    }));
    if (short) nodes.push(make("rect", {
      x, y: base - coveredHeight - shortHeight, width, height: shortHeight, fill: "#c5532c",
    }));
  }

  nodes.push(line(left, base, right, base, "#71828a", 1.5));
  for (let demand = min; demand <= max; demand += 50) {
    nodes.push(line(xAt(demand), base, xAt(demand), base + 6, "#71828a", 1.5));
    nodes.push(label(xAt(demand), 256, "middle", String(demand)));
  }

  // Pale edges go first so that they never cover a neighbouring marker.
  const marker = (value, stroke, width, extra) =>
    line(xAt(value), 8, xAt(value), base, stroke, width, extra);
  for (const value of new Set([stock, threshold])) {
    if (inRange(value)) nodes.push(marker(value, "#fffefa", 5));
  }
  if (inRange(stock)) nodes.push(marker(stock, "#142f3c", 3));
  if (inRange(threshold)) nodes.push(marker(threshold, "#68589b", 3, { "stroke-dasharray": "8 6" }));

  svg.setAttribute("viewBox", "0 0 660 268");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.setAttribute("width", "100%");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-labelledby", `${prefix}-title`);
  svg.setAttribute("aria-describedby", `${prefix}-desc`);
  svg.replaceChildren(...nodes);
}
