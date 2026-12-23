import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { exportRouter } from "./exports.mjs";

if (!existsSync("first-export/worker.mjs")) throw Error("Run npm run starter first.");
process.umask(0o077);
const db = new DatabaseSync("first-export/first-export.sqlite");
const app = express();

// Serve only the three UI files. Keep the SQLite directory private.
for (const [route, file] of [["/", "report.html"], ["/export-button.mjs", "export-button.mjs"], ["/poll.mjs", "poll.mjs"]]) {
  app.get(route, (req, res) => {
    res.set("Cache-Control", "no-store").sendFile(file, { root: import.meta.dirname, cacheControl: false });
  });
}

// Local demo only. Every caller is the same synthetic user.
app.use("/exports", (req, res, next) => {
  req.user = { id: "demo" };
  next();
}, exportRouter(db));

const server = app.listen(0, "127.0.0.1", () => {
  const origin = `http://127.0.0.1:${server.address().port}`;
  console.log(`export URL=${origin}/exports/november`);
  console.log(`Open ${origin}/ for the export form.`);
});
