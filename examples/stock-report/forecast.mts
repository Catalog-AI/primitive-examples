// One fixed sequence of daily demand for every stock count.
export function forecast(stock: number) {
  let seed = 1;
  let stockouts = 0;
  for (let month = 0; month < 100_000; month++) {
    let demand = 0;
    for (let day = 0; day < 30; day++) {
      seed = (seed * 16807) % 2147483647;
      demand += seed % 21;
    }
    if (demand > stock) stockouts++;
  }
  return { stock, stockouts };
}
