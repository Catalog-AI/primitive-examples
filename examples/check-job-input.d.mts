import type { Buffer } from "node:buffer";

/** A summary without input values. Pass the original bytes before parsing. */
export function checkJobInput(bytes: Buffer):
  | { ok: true; fileBytes: number; serializedBytes: number; remainingBytes: number }
  | { ok: false; error: { code: string; message: string; line?: number; column?: number } };

/** Throws on a failed check. The returned value is private and still needs schema validation. */
export function parseJobInput(bytes: Buffer): unknown;
