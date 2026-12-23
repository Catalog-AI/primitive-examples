import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { exportRouter } from "./exports.mjs";

if (!existsSync("first-export/worker.mjs")) throw Error("Run npm run starter first.");
process.umask(0o077);
const db = new DatabaseSync("first-export/first-export.sqlite");
const app = express();

// Local demo only. Every caller is the same synthetic user.
app.use("/exports", (req, res, next) => {
  req.user = { id: "demo" };
  next();
}, exportRouter(db));

const server = app.listen(0, "127.0.0.1", () => {
  console.log(`export URL=http://127.0.0.1:${server.address().port}/exports/november`);
});
