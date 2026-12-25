// From a reviewed checkout on macOS or Linux, run this script in the desired
// output directory. The repository root package stays private.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import manifest from "./manifest.json" with { type: "json" };

const source = new URL("../../", import.meta.url);
const stage = mkdtempSync(join(tmpdir(), "first-worker-"));
try {
  function copy(url, name) {
    const dest = join(stage, name);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(url, dest);
    chmodSync(dest, name === manifest.bin["primitive-first-worker"] ? 0o755 : 0o644);
  }

  copy(new URL("./manifest.json", import.meta.url), "package.json");
  copy(new URL("./README.md", import.meta.url), "README.md");
  copy(new URL("LICENSE", source), "LICENSE");
  for (const path of manifest.files) {
    // Keep the npm guide out of the repository's independently released skills.
    const url = path === "skills/primitive-local-forecast/SKILL.md"
      ? new URL("./forecast-skill.md", import.meta.url)
      : new URL(path, source);
    copy(url, path);
  }

  execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--pack-destination", process.cwd()], {
    cwd: stage,
    stdio: "inherit",
  });
} finally {
  rmSync(stage, { recursive: true, force: true });
}
