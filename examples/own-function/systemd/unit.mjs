// Run from the persistent app root. This prints a user unit without installing it.
import { statSync } from "node:fs";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major !== 24 || minor < 20) throw new Error("Use Node 24.20 or later on the 24.x line.");

const root = process.cwd();
const node = process.execPath;
for (const path of [root, node]) {
  // Keep unit specifiers, substitutions, escaping and line breaks out of the output.
  if (!/^\/[A-Za-z0-9._/@+ -]+$/.test(path) || path.endsWith(" ")) {
    throw new Error("Use simple absolute paths for the app and Node, or write the unit by hand.");
  }
}
for (const file of ["job.json", "worker.mjs", "_serve.mjs"]) {
  if (!statSync(`first-job/${file}`, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Run from the app root after generating first-job with serve support.");
  }
}

process.stdout.write(`[Unit]
Description=Calculate queued reports

[Service]
Type=exec
WorkingDirectory=${root}
ExecStart="${node}" first-job/worker.mjs serve --timeout-ms 30000
UMask=0077
KillMode=mixed
TimeoutStopSec=45s
Restart=no

[Install]
WantedBy=default.target
`);
