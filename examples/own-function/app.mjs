import { readFileSync } from "node:fs";
import { buildReport } from "./src/report.ts";

const input = JSON.parse(readFileSync(0, "utf8"));
console.log(JSON.stringify(buildReport(input)));
