import { Jobs } from '@primitivesystemsdev/sdk';
import type { Target } from './inventory-tools.ts';

const readTimeoutMs = 10_000;

// Nonsecret server configuration. Never accept these from the client or model,
// and never learn reviewedDigest from the service being checked.
export interface ExpectedTarget {
  workspaceId: string;
  projectId: string;
  inventoryVersion: string;
  reviewedDigest: string;
  budgetRevision: string;
}

function matches(value: unknown, pattern: RegExp) {
  return typeof value === 'string' && pattern.test(value);
}

// Bounds the wait. It does not abort the underlying GET.
async function withTimeout<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out')), readTimeoutMs);
  });
  try {
    return await Promise.race([read, expired]);
  } finally {
    clearTimeout(timer);
  }
}

async function mismatch(jobs: Jobs, expected: ExpectedTarget) {
  const me = await withTimeout(jobs.me());
  const scopes: unknown = me.scopes;
  if (
    me.workspaceId !== expected.workspaceId ||
    me.projectId !== expected.projectId ||
    me.environment !== 'development' ||
    !Array.isArray(scopes) ||
    scopes.length !== 2 ||
    !scopes.includes('read') ||
    !scopes.includes('run')
  )
    return 'Wrong project, environment or permissions';

  const { items } = await withTimeout(jobs.jobs.list());
  const job = items.find((item) => item.name === 'inventory');
  const version = job?.versions.find((v) => v.id === expected.inventoryVersion);
  if (
    job?.activeVersionId !== expected.inventoryVersion ||
    version?.active !== true ||
    version.name !== 'inventory' ||
    version.timeoutSeconds !== 120 ||
    version.maxAttempts !== 2
  )
    return 'Check the active inventory version and settings';
  if (version.digest !== expected.reviewedDigest)
    return 'Check the active bundle against the reviewed digest';
}

// Call on the server before offering a paid action. The result is a point-in-time
// check: the active deployment can still change before a later submission.
export async function verifyTarget(apiKey: string, expected: ExpectedTarget) {
  // Copy before the first await, so later config changes cannot affect the check.
  const reviewed: ExpectedTarget = { ...expected };
  if (
    !matches(apiKey, /^\S+$/) ||
    !matches(reviewed.workspaceId, /^ws_[a-f0-9]{32}$/) ||
    !matches(reviewed.projectId, /^prj_[a-f0-9]{32}$/) ||
    !matches(reviewed.inventoryVersion, /^ver_[a-f0-9]{32}$/) ||
    !matches(reviewed.reviewedDigest, /^[a-f0-9]{64}$/) ||
    // Same label rule as Target in inventory-tools.ts.
    !matches(reviewed.budgetRevision, /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/)
  )
    throw new Error('Configure the key and expected target first');

  let jobs: Jobs;
  let problem: string | undefined;
  try {
    jobs = new Jobs({
      apiKey,
      baseUrl: 'https://primitivesystems.dev',
      retries: 0,
      timeoutMs: readTimeoutMs,
    });
    problem = await mismatch(jobs, reviewed);
  } catch {
    // Drop the original error because it may contain an upstream body or the key.
    throw new Error('Could not read the deployment');
  }
  if (problem) throw new Error(problem);

  const target: Target = {
    project: reviewed.projectId,
    environment: 'development',
    inventoryVersion: reviewed.inventoryVersion,
    budgetRevision: reviewed.budgetRevision,
  };
  return { jobs, target };
}
