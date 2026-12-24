import read, { InvalidInputError, InvalidSpreadsheetError } from "read-excel-file/node";

const layout = {
  Orders: ["Order", "SKU", "Ordered"],
  Receipts: ["Line", "Order", "SKU", "Received"],
};
const isCode = value => typeof value === "string" && /^[A-Z0-9-]{1,32}$/.test(value);

export async function reconcile(input) {
  const invalidFile = { ok: false, issue: "Supply a values-only .xlsx file up to 180 KiB." };
  const xlsx = input?.xlsx;
  if (typeof xlsx !== "string" || !xlsx.length || xlsx.length > 180 * 1024 * 4 / 3) return invalidFile;
  const bytes = Buffer.from(xlsx, "base64");
  if (bytes.toString("base64") !== xlsx) return invalidFile;

  let sheets;
  try {
    sheets = await read(bytes, { detailed: true, trim: false, worker: false });
  } catch (error) {
    if (error instanceof InvalidInputError || error instanceof InvalidSpreadsheetError) return invalidFile;
    throw error;
  }

  const orders = new Map();
  const seen = new Set();
  for (const [sheet, header] of Object.entries(layout)) {
    const tab = sheets.find(item => item.sheet === sheet);
    if (!tab || tab.mergedCells.length || sheets.length !== 2) {
      return { ok: false, issue: "Use only Orders and Receipts tabs without merged cells." };
    }
    const rows = tab.cells;
    if (!rows.length || rows.length > 4001 || (sheet === "Orders" && rows.length < 2)) {
      return { ok: false, sheet, issue: "Include a header, at least one order and at most 4000 data rows per tab." };
    }
    for (const [index, cells] of rows.entries()) {
      const problem = issue => ({ ok: false, sheet, row: index + 1, issue });
      if (cells.some(cell => cell?.formula !== undefined)) return problem("Paste values instead of formulas.");
      const values = cells.map(cell => cell?.value);
      if (!index) {
        if (values.length !== header.length || header.some((name, i) => values[i] !== name)) {
          return problem("Use columns in this order: " + header.join(", "));
        }
        continue;
      }
      if (values.length !== header.length) return problem("Use one cell per column.");
      const [line, order, sku, units] = sheet === "Orders" ? [null, ...values] : values;
      if (!isCode(order) || !isCode(sku)) {
        return problem("Keep Order and SKU as text codes, including leading zeros.");
      }
      if (!Number.isInteger(units) || units < 1 || units > 1000000) {
        return problem("Enter " + header.at(-1) + " as a number from 1 to 1000000 in whole units.");
      }
      const key = order + "/" + sku;
      if (sheet === "Orders") {
        if (orders.has(key)) return problem("Combine duplicate Order and SKU lines.");
        orders.set(key, { order, sku, ordered: units, received: 0 });
      } else {
        if (!isCode(line) || seen.has(line)) return problem("Use a unique text code for each receipt line.");
        const item = orders.get(key);
        if (!item) return problem("Match Order and SKU to a line on Orders.");
        seen.add(line);
        item.received += units;
      }
    }
  }

  const exceptions = [...orders.values()].filter(item => item.ordered !== item.received);
  return {
    ok: true,
    matched: orders.size - exceptions.length,
    exceptions: exceptions.length,
    first: exceptions.slice(0, 20),
  };
}
