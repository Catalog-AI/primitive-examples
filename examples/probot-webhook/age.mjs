// Stand-in for a slow report. Keep it pure: the worker may repeat it after a crash.
export function age({ id, created_at, closed_at }) {
  return { id, age_seconds: (Date.parse(closed_at) - Date.parse(created_at)) / 1000 };
}
