export type Receipt =
  | { id: string; status: "pending" }
  | { id: string; status: "succeeded"; bytes: number; sha256: string };

export type Reply =
  | { ok: true; receipt: Receipt }
  | { ok: false; outcome: "not_started" | "unknown" };

/** Limit the helper process to 1–60,000 ms. Defaults to 10,000 ms. */
export type Options = { timeoutMs?: number };

/** Use the original JSON bytes. If the outcome is unknown, keep the same ID and bytes. */
export function requestJob(id: string, input: Uint8Array, options?: Options): Promise<Reply>;

/** Check the receipt for an ID. This cannot confirm which input the caller submitted. */
export function readJobStatus(id: string, options?: Options): Promise<Reply>;
