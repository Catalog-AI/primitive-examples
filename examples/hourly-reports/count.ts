type Input = { start: string; end: string; events: { at: string }[] };

function instant(text: string): number {
  const ms = Date.parse(text);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== text) {
    throw new Error("Use ISO UTC timestamps with milliseconds.");
  }
  return ms;
}

// Count events in [start, end). The answer depends only on the input, so a
// worker can safely repeat the calculation after an interruption.
export function count({ start, end, events }: Input): { count: number } {
  const from = instant(start);
  const to = instant(end);
  if (from >= to) throw new Error("Expected a start before the end.");
  const inside = events.filter(({ at }) => {
    const time = instant(at);
    return time >= from && time < to;
  });
  return { count: inside.length };
}
