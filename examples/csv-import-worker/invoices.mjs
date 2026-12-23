// Only the unquoted, two-column format in invoices.csv. No database writes.
// A bad file is a completed validation with a reason, so it cannot block later jobs.
export function parseInvoices(csv) {
  const lines = csv.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (lines[0] !== "invoice_id,amount_cents") return { line: 1, error: "header" };
  if (lines.length < 2) return { line: 2, error: "missing_invoice" };
  if (lines.length > 2001) return { line: 2002, error: "too_many_invoices" };

  const rows = [];
  const seen = new Set();
  for (let i = 1; i < lines.length; i++) {
    const match = /^([A-Z0-9][A-Z0-9_-]{0,31}),(0|[1-9][0-9]{0,8})$/.exec(lines[i]);
    if (!match) return { line: i + 1, error: "invalid_invoice" };
    const [, invoice, cents] = match;
    if (seen.has(invoice)) return { line: i + 1, error: "duplicate_invoice" };
    seen.add(invoice);
    rows.push([invoice, Number(cents)]);
  }
  return { rows };
}
