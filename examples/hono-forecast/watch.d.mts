export type ForecastOutcome =
  | { status: "succeeded"; stockoutPercent: number }
  | { status: "pending" | "cancelled" | "unknown" | "not_found" | "conflict" };

/** Read one approved revision. Only a pending response leads to another GET. */
export function watchForecast(
  read: (signal: AbortSignal) => Promise<Response>,
  signal?: AbortSignal,
): Promise<ForecastOutcome>;
