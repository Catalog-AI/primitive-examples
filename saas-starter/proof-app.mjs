// Only these five files from the upstream starter are needed for this proof.
// Fetch exact bytes without installer or build scripts from the upstream checkout.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import timers from "node:timers/promises";

export const revision = "6e33e58b1e553a41fe22e6b941a7229a002de361";
const files = {
  "lib/db/queries.ts":
    "95aaa08514507e3c1f0187d90fac83b5412b2d9b87e3e5ae5e2db6596ddb95a2",
  "lib/db/drizzle.ts":
    "575a027be4de2f55a8e9731370f20bb0757eb8f7046797cb282f5da06837bdb2",
  "lib/db/schema.ts":
    "e519f05ec417d67268e7232693cea086c68bc9694c14f23879e0331701159d3f",
  "lib/auth/session.ts":
    "1d5554c833d387845ef758582f96d7e6057f3ff8dae88db335be6f9fe3e30d00",
  "lib/db/migrations/0000_soft_the_anarchist.sql":
    "5a710a65173f1c510ebe80d425fbaa0696bdc850f77be850e3bff22e5bcc5ebb",
};

// Accept whole seconds up to one minute. Dates and longer waits fail promptly.
function retryDelay(response) {
  const value = response.headers.get("retry-after") ?? "";
  if (/^\d+$/.test(value) && Number(value) <= 60) return Number(value) * 1000;
}

// Allow one retry per file, for a stalled read or a 429 with a short Retry-After.
// Never retry a rejected source or digest.
async function download(name) {
  const url = `https://raw.githubusercontent.com/nextjs/saas-starter/${revision}/${name}`;
  let limited = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const signal = AbortSignal.timeout(20000);
    let delay;
    try {
      const response = await fetch(url, { redirect: "error", signal });
      assert.ok(
        !response.redirected && response.url === url,
        `Unexpected source for ${name}`,
      );
      if (attempt === 0 && response.status === 429)
        delay = retryDelay(response);
      if (delay === undefined) {
        assert.equal(response.status, 200, name);
        return Buffer.from(await response.arrayBuffer());
      }
      // Honor the wait even if discarding the body fails.
      await response.body?.cancel().catch(() => {});
    } catch (error) {
      // Reading the body can reject with AbortError after the deadline fires.
      if (!signal.aborted || !["TimeoutError", "AbortError"].includes(error?.name))
        throw error;
    }
    if (delay !== undefined) {
      limited = true;
      await timers.setTimeout(delay);
    }
  }
  throw new Error(
    limited
      ? `Timed out downloading ${name} after a 429`
      : `Timed out twice downloading ${name}`,
  );
}

// Check each file before writing it, even when the parent already verified it.
async function copyPinned(target, checkout) {
  for (const [name, digest] of Object.entries(files)) {
    const bytes = checkout
      ? await readFile(resolve(checkout, name))
      : await download(name);
    assert.equal(hash("sha256", bytes), digest, name);
    await mkdir(dirname(join(target, name)), { recursive: true });
    await writeFile(join(target, name), bytes, { flag: "wx" });
  }
}

// Lend the caller a checkout. Only a directory created here is ever removed.
export async function withCheckout(checkout, use) {
  if (checkout !== undefined) {
    assert.ok(checkout, "Expected a path to the starter");
    return use(resolve(checkout));
  }
  const staged = await mkdtemp(join(tmpdir(), "saas-starter-"));
  try {
    await copyPinned(staged);
    return await use(staged);
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export async function prepare(app, checkout) {
  await copyPinned(app, checkout);
  const source = import.meta.dirname;
  await cp(join(source, "app"), join(app, "app"), { recursive: true });
  await cp(join(source, "package.json"), join(app, "package.json"));
  await symlink(join(source, "node_modules"), join(app, "node_modules"), "dir");
  await writeFile(
    join(app, "app/layout.tsx"),
    'export default function Layout({children}: {children: React.ReactNode}) { return <html lang="en"><body>{children}</body></html> }',
  );
  await writeFile(
    join(app, "next.config.mjs"),
    "export default { devIndicators: false, experimental: { cpus: 2 } };",
  );
  await writeFile(
    join(app, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "esnext",
        moduleResolution: "bundler",
        allowImportingTsExtensions: true,
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        jsx: "react-jsx",
        paths: { "@/*": ["./*"] },
        esModuleInterop: true,
      },
      include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
      exclude: ["node_modules"],
    }),
  );
  return readFile(
    join(app, "lib/db/migrations/0000_soft_the_anarchist.sql"),
    "utf8",
  );
}
