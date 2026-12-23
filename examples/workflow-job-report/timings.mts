export type JobTimings = {
  repositoryId: number;
  jobId: number;
  steps: Array<{ number: number; start: number; end: number } | null>;
};

export function summarize({ repositoryId, jobId, steps }: JobTimings) {
  const durations = steps
    .filter(step => step !== null)
    .map(({ number, start, end }) => ({ number, ms: end - start }))
    .sort((a, b) => b.ms - a.ms || a.number - b.number);

  return {
    repositoryId,
    jobId,
    untimed: steps.length - durations.length,
    longest: durations.slice(0, 3),
  };
}
