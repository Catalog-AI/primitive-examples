// Search 8-bit sRGB. Measure edits by squared distance in the three channel values.
const linear = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const light = (r: number, g: number, b: number) =>
  0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b];
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const rgb = (hex: string) =>
  [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

function nearest(text: string, background: number) {
  const [red, green, blue] = rgb(text);
  let best = Infinity;
  let replacement = "";
  for (let r = 0; r < 256; r++) {
    for (let b = 0; b < 256; b++) {
      const distance = (r - red) ** 2 + (b - blue) ** 2;
      if (distance >= best) continue;
      const fits = (g: number) => ratio(light(r, g, b), background) >= 4.5;
      // At fixed red and blue, luminance increases with green. If the original
      // green fails, find the closest passing value on each side by bisection.
      for (let good of fits(green) ? [green] : [0, 255]) {
        if (!fits(good)) continue;
        let bad = green;
        while (Math.abs(good - bad) > 1) {
          const mid = (good + bad) >> 1;
          if (fits(mid)) good = mid;
          else bad = mid;
        }
        const score = distance + (good - green) ** 2;
        if (score < best) {
          best = score;
          replacement = "#" + [r, good, b].map(c => c.toString(16).padStart(2, "0")).join("");
        }
      }
    }
  }
  return replacement;
}

export function checkPalette(colors: string[]) {
  const changes = [];
  for (const paper of colors) {
    const background = light(...rgb(paper));
    for (const text of colors) {
      if (paper === text) continue;
      const before = ratio(light(...rgb(text)), background);
      if (before < 4.5) changes.push({ paper, text, before, replacement: nearest(text, background) });
    }
  }
  return { colors, changes };
}
