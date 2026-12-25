import type { Buffer } from "node:buffer";

/** Returns a diagnostic for an unsupported local worker runtime. */
export function workerRuntimeError(version?: string): string | undefined;

/** A summary without input values. Pass the original bytes before parsing. */
export function checkJobInput(bytes: Buffer):
  | { ok: true; fileBytes: number; serializedBytes: number; remainingBytes: number }
  | { ok: false; error: { code: string; message: string; line?: number; column?: number } };

/** Throws on a failed check. The returned value is private and still needs schema validation. */
export function parseJobInput(bytes: Buffer): unknown;

/** Check one bounded stdin sample. Also rejects integers outside the safe range. */
export function checkStdinSample(): Promise<ReturnType<typeof checkJobInput>>;

/** Map parsed JSON to the reviewed job input without changing the original request. */
export function toStagedInput(value: unknown, inputEnvelope: unknown): object;
