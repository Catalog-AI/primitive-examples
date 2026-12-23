const { resolve } = require("node:path");

// PM2 treats a script path containing a space as a shell command.
if (process.execPath.includes(" ")) throw new Error("Use a Node executable path without spaces.");

module.exports = {
  apps: [{
    name: "latency-report-worker",
    cwd: resolve(__dirname, ".."),
    // Run the CLI as Node's main module. PM2's Node wrapper imports .mjs files.
    script: process.execPath,
    interpreter: "none",
    args: ["first-job/worker.mjs", "serve", "--timeout-ms", "30000"],
    exec_mode: "fork",
    instances: 1,
    filter_env: true,
    watch: false,
    autorestart: false,
    // Signal the loop first so it can wait for its current calculation.
    treekill: false,
    kill_timeout: 45_000,
  }],
};
