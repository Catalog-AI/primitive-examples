export type ExportRead =
  | { status: "ready"; href: string; month: string; rows: number; bytes: number; sha256: string }
  | { status: "pending"; reason: "budget-elapsed" }
  | { status: "pending"; reason: "server-busy"; retryAfterMs: number }
  | { status: "missing" }
  | { status: "failed"; reason: string; httpStatus?: number };

export function resumeExport(options: {
  key: string;
  month: string;
  signal?: AbortSignal;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  maxPolls?: number;
  budgetMs?: number;
}): Promise<ExportRead>;
