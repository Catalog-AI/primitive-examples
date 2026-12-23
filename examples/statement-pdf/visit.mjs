// Two separate synthetic requests to the same account's November statement.
import { hash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { snapshot } from "./fixture.mjs";
import { statementResponse } from "./local.mts";

const [action, save, ...extra] = process.argv.slice(2);
if (
  !["request", "download"].includes(action) ||
  extra.length ||
  (save !== undefined && (action !== "download" || save !== "--save"))
) {
  throw new Error("Use node visit.mjs request or node visit.mjs download [--save]");
}

const method = action === "request" ? "POST" : "GET";
const response = await statementResponse(method, async () => snapshot);
if (response.status === 200 && method === "GET") {
  const pdf = Buffer.from(await response.arrayBuffer());
  if (save) writeFileSync("statements.pdf", pdf, { flag: "wx", mode: 0o600 });
  console.log(JSON.stringify({ status: 200, bytes: pdf.length, sha256: hash("sha256", pdf) }));
} else {
  console.log(JSON.stringify({ status: response.status }));
  if (!response.ok) process.exitCode = 1;
}
