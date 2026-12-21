import { PDFDocument, StandardFonts, rgb } from "pdf-lib/dist/pdf-lib.esm.js";

type Site = { code: string; received: number; picked: number; returns: number };
type Snapshot = { month: string; account: string; sites: Site[] };
type Context = {
  signal: AbortSignal;
  artifacts: {
    put(name: string, body: Uint8Array, type: string): Promise<{ id: string }>;
    commit(id: string): Promise<{ id: string; committed: boolean }>;
  };
};

export function parse(value: unknown): Snapshot {
  const invalid = () => {
    throw Object.assign(new Error("Invalid monthly snapshot"), { permanent: true });
  };
  const input = value as Snapshot;
  if (
    !input ||
    typeof input !== "object" ||
    Object.keys(input).length !== 3 ||
    typeof input.account !== "string" ||
    !/^AC-[0-9]{5}$/.test(input.account) ||
    typeof input.month !== "string" ||
    !/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(input.month) ||
    !Array.isArray(input.sites) ||
    input.sites.length < 1 ||
    input.sites.length > 50
  )
    invalid();
  const seen = new Set<string>();
  for (const site of input.sites) {
    if (
      !site ||
      typeof site !== "object" ||
      Object.keys(site).length !== 4 ||
      typeof site.code !== "string" ||
      !/^[A-Z]{3}-[0-9]{3}$/.test(site.code) ||
      seen.has(site.code) ||
      ![site.received, site.picked, site.returns].every(
        (q) => Number.isSafeInteger(q) && q >= 0 && q <= 99999,
      )
    )
      invalid();
    seen.add(site.code);
  }
  return input;
}

// All sites belong to one application-authorized snapshot. Preserve their order.
const usd = (cents: number) => Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");
export async function render(input: Snapshot, signal: AbortSignal) {
  // Automatic creation and modification timestamps would vary across attempts.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const title = await pdf.embedFont(StandardFonts.TimesRoman);
  const ink = rgb(0.08, 0.19, 0.2),
    muted = rgb(0.31, 0.4, 0.4),
    accent = rgb(0.0, 0.4, 0.34);
  const tint = rgb(0.91, 0.96, 0.94),
    rule = rgb(0.79, 0.84, 0.83);
  pdf.setTitle("Warehouse statement " + input.month);
  for (const [i, site] of input.sites.entries()) {
    signal.throwIfAborted();
    const page = pdf.addPage([612, 792]);
    function line(
      text: string,
      x: number,
      y: number,
      size: number,
      font = body,
      color = ink,
      right = false,
    ) {
      page.drawText(text, {
        x: right ? x - font.widthOfTextAtSize(text, size) : x,
        y,
        size,
        font,
        color,
      });
    }
    function box(x: number, y: number, width: number, height: number, color = rule) {
      page.drawRectangle({ x, y, width, height, color });
    }
    box(48, 743, 516, 3, accent);
    line("OPERATIONS    /    WAREHOUSE", 48, 715, 10, bold, accent);
    line("SAMPLE DATA", 564, 715, 10, bold, muted, true);
    line("Monthly statement", 48, 646, 40, title);
    line(input.month, 564, 649, 18, body, ink, true);
    box(48, 558, 516, 58, tint);
    line("ACCOUNT", 64, 595, 9, bold, muted);
    line(input.account, 64, 573, 15, bold);
    line("SITE", 292, 595, 9, bold, muted);
    line(site.code, 292, 573, 15, bold);
    line("CURRENCY", 548, 595, 9, bold, muted, true);
    line("USD", 548, 573, 15, bold, ink, true);
    line("SERVICE", 48, 502, 10, bold, muted);
    for (const [label, x] of [
      ["UNITS", 308],
      ["RATE", 424],
      ["AMOUNT", 564],
    ] as const)
      line(label, x, 502, 10, bold, muted, true);
    box(48, 488, 516, 1, ink);
    let total = 0;
    const charges = [
      ["Goods received", site.received, 45],
      ["Orders picked", site.picked, 125],
      ["Returns handled", site.returns, 260],
    ] as const;
    for (const [j, [label, units, price]] of charges.entries()) {
      const y = 454 - j * 52;
      total += units * price;
      line(label, 48, y, 13);
      line(String(units), 308, y, 13, body, ink, true);
      line(usd(price), 424, y, 13, body, ink, true);
      line(usd(units * price), 564, y, 13, body, ink, true);
      box(48, y - 18, 516, 0.6);
    }
    line("Site total", 48, 277, 16, bold);
    line("USD " + usd(total), 564, 276, 23, bold, accent, true);
    line("How to read this page", 48, 186, 12, bold);
    line(
      "Each amount is the unit count multiplied by a sample rate. The total covers this site only.",
      48,
      163,
      11,
      body,
      muted,
    );
    line("For demonstration only. No payment is due.", 48, 145, 11, body, muted);
    box(48, 86, 516, 1);
    line(input.account + "   /   " + site.code + "   /   " + input.month, 48, 60, 10, body, muted);
    line(String(i + 1) + "   /   " + input.sites.length, 564, 60, 10, bold, ink, true);
  }
  return pdf.save();
}

export default {
  name: "statements",
  input: { parse },
  timeoutSeconds: 120,
  maxAttempts: 2,
  async run(input: Snapshot, ctx: Context) {
    const bytes = await render(input, ctx.signal);
    const file = await ctx.artifacts.put("statements.pdf", bytes, "application/octet-stream");
    const receipt = await ctx.artifacts.commit(file.id);
    return { artifactId: file.id, receipt: receipt.id, pages: input.sites.length };
  },
};
