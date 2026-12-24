const { resolve } = require("node:path");

module.exports = {
  apps: [{
    name: "latency-report-worker",
    cwd: resolve(__dirname, ".."),
    // PM2 treats spaces in script as a shell command. Pass Node as one literal
    // argument to env, which replaces itself with the CLI in the same process.
    script: "/usr/bin/env",
    interpreter: "none",
    args: [process.execPath, "first-job/worker.mjs", "serve", "--timeout-ms", "30000"],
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
