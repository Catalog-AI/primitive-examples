export function calculate({ invoices, payment }: { invoices: number[], payment: number }) {
  const missing = invoices.length + 1;
  const counts = new Array<number>(payment + 1).fill(missing);
  counts[0] = 0;
  for (const amount of invoices) {
    // Descend so each invoice counts at most once, even for equal amounts.
    for (let sum = payment; sum >= amount; sum--) {
      counts[sum] = Math.min(counts[sum], 1 + counts[sum - amount]);
    }
  }
  return { minimumInvoices: counts[payment] === missing ? null : counts[payment] };
}
