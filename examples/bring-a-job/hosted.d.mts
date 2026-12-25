import type { Buffer } from "node:buffer";

export type Target = {
  workspaceId: string;
  projectId: string;
  versionId: string;
  name: string;
  digest: string;
  maxCreditMicroUsd: number;
  /** Whole seconds, 30–3600. Defaults to 30. Reuse the reviewed value after a restart. */
  timeoutSeconds?: number;
};

type MaybePromise<T> = T | Promise<T>;
type Store = {
  get(owner: string, id: string): MaybePromise<string | null>;
  swap(owner: string, id: string, before: string | null, after: string): MaybePromise<boolean>;
};
export type Sample = {
  originalBytes: Buffer;
  comparison: unknown;
  preview: unknown;
  savedResult: unknown;
};

export function stagedRun(store: Store, owner: string, id: string, target: Target): {
  prepare(sample: Sample): Promise<Target & {
    baseUrl: string; environment: string; backend: string;
    timeoutSeconds: number; maxAttempts: number; reservedSeconds: number;
    /** Only for a top-level array. The digest still covers the original bytes. */
    inputEnvelope?: "items";
    inputSha256: string; resultSha256: string; reviewSha256: string;
  }>;
  submit(apiKey: string, approvedSha256: string, originalBytes: Buffer): Promise<
    { status: "accepted"; runId: string } | { status: "blocked" | "check" | "unknown" }
  >;
  check(apiKey: string, savedResult: unknown): Promise<{
    status: "prepared" | "unknown" | "pending" | "matched" | "different" | "failed" | "unverified";
  }>;
};
