import { isUtf8 } from "node:buffer";
import { parseInvoices } from "./invoices.mjs";

function checkedRows({ cents, csv }) {
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 250_000) throw new Error("Invalid payment");
  const { rows } = parseInvoices(csv);
  if (!rows) throw new Error("Invalid invoice export");
  return rows;
}

export function matchPayment(input) {
  const rows = checkedRows(input);
  const { cents } = input;
  // Count up to two ways to reach each total. Descend to use each row once.
  const ways = new Uint8Array(cents + 1);
  const last = new Uint16Array(cents + 1);
  ways[0] = 1;
  for (const [i, [, amount]] of rows.entries()) {
    if (!amount) continue;
    for (let total = cents; total >= amount; total--) {
      if (!ways[total - amount]) continue;
      // Never overwrite the first path, even if a subtotal later becomes ambiguous.
      if (!ways[total]) last[total] = i;
      ways[total] = Math.min(2, ways[total] + ways[total - amount]);
    }
    if (ways[cents] === 2) return { match: "ambiguous" };
  }
  if (!ways[cents]) return { match: "none" };
  const invoices = [];
  for (let rest = cents; rest > 0;) {
    const [id, amount] = rows[last[rest]];
    invoices.push(id);
    rest -= amount;
  }
  return { match: "unique", invoices: invoices.reverse() };
}

// Produce one deterministic request. Keep the CSV text, including line endings.
if (import.meta.main) {
  try {
    if (process.stdin.isTTY || process.argv.length !== 3 || !/^[1-9]\d{0,5}$/.test(process.argv[2]))
      throw new Error();
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 131_072) throw new Error();
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (!isUtf8(bytes)) throw new Error();
    const input = { cents: Number(process.argv[2]), csv: bytes.toString("utf8") };
    checkedRows(input);
    console.log(JSON.stringify(input));
  } catch {
    console.error("Use node payment.mjs CENTS < invoices.csv with 1–250000 cents and a valid UTF-8 invoice export.");
    process.exitCode = 1;
  }
}
