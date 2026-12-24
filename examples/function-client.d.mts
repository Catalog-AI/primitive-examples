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

export type CheckedReply = Reply | { ok: false; outcome: "conflict" };

/**
 * Save a request like requestJob, but report a confirmed mismatch as "conflict".
 * The ID was already saved with different bytes (even just whitespace) or a different job definition.
 * This call changed nothing. Use a new ID for new input. "unknown" can still hide a conflict.
 */
export function requestJobChecked(id: string, input: Uint8Array, options?: Options): Promise<CheckedReply>;

/** Check the receipt for an ID. This cannot confirm which input the caller submitted. */
export function readJobStatus(id: string, options?: Options): Promise<Reply>;

/**
 * Confirm that an ID was saved with these exact bytes and this job definition, then return its receipt.
 * Use it after a lost reply, before readJobResult. It never saves or replays a request.
 * "conflict" means the saved bytes or job definition differ. "unknown" includes a missing ID
 * or an unreadable queue, so it does not prove that nothing was saved.
 */
export function readJobStatusChecked(id: string, input: Uint8Array, options?: Options): Promise<CheckedReply>;

/**
 * Read the saved JSON value for a succeeded receipt without running the job.
 * JSON.stringify(value) reproduces the verified UTF-8 JSON without a trailing newline.
 * Check the owner in your app and use the same queue that issued the receipt.
 */
export function readJobResult(
  receipt: Extract<Receipt, { status: "succeeded" }>,
  options?: Options,
): Promise<ResultReply>;
