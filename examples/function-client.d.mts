export type Receipt =
  | { id: string; status: "pending" }
  | { id: string; status: "succeeded"; bytes: number; sha256: string };

export type Reply =
  | { ok: true; receipt: Receipt }
  | { ok: false; outcome: "not_started" | "unknown" };

export type ResultReply = { ok: true; value: unknown } | Extract<Reply, { ok: false }>;

/** Limit the helper process to 1–60,000 ms. Defaults to 10,000 ms. */
export type Options = { timeoutMs?: number };

/** Use the original JSON bytes. If the outcome is unknown, keep the same ID and bytes. */
export function requestJob(id: string, input: Uint8Array, options?: Options): Promise<Reply>;

/** Check the receipt for an ID. This cannot confirm which input the caller submitted. */
export function readJobStatus(id: string, options?: Options): Promise<Reply>;

/**
 * Read the saved JSON value for a succeeded receipt without running the job.
 * JSON.stringify(value) reproduces the verified UTF-8 JSON without a trailing newline.
 * Check the owner in your app and use the same queue that issued the receipt.
 */
export function readJobResult(
  receipt: Extract<Receipt, { status: "succeeded" }>,
  options?: Options,
): Promise<ResultReply>;
