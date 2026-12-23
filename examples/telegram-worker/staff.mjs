// Use the same synthetic lunch rush for every staffing choice.
export function simulate(counters) {
  if (!Number.isInteger(counters) || counters < 2 || counters > 5) throw new RangeError();
  let seed = 42;
  function draw(n) {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed * n) / 2147483647);
  }

  const bins = Array.from({ length: 6 }, () => ({ count: 0, wait: 0, long: 0 }));
  const free = Array(counters);
  for (let day = 0; day < 10_000; day++) {
    free.fill(0);
    for (let minute = 0; minute < 60; minute++) {
      // One customer per minute, two per minute during the middle 20 minutes.
      const interval = minute >= 20 && minute < 40 ? 30 : 60;
      for (let offset = 0; offset < 60; offset += interval) {
        const arrival = minute * 60 + offset + draw(interval);
        const counter = free.indexOf(Math.min(...free));
        const wait = Math.max(0, free[counter] - arrival);
        free[counter] = arrival + wait + 120 + draw(121);
        const bin = bins[Math.floor(minute / 10)];
        bin.count++;
        bin.wait += wait;
        if (wait >= 120) bin.long++;
      }
    }
  }

  const rows = bins.map(({ count, wait, long }, i) =>
    [i * 10, count, Math.round(wait / count), long].join(","));
  const csv = ["arrival_minute_start,customers,mean_wait_seconds,waited_at_least_120s",
    ...rows, ""].join("\r\n");
  const late = bins.reduce((sum, bin) => sum + bin.long, 0);
  const total = bins.reduce((sum, bin) => sum + bin.count, 0);
  return { csv, caption: `${counters} counters. ${(100 * late / total).toFixed(1)}% of simulated customers waited at least 2 minutes.` };
}
