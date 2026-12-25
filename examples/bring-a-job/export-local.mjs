// Run beside forecast-worker/. Pipe in the saved result of the approved forecast.
import { readFileSync, writeFileSync } from "node:fs";
import { localForecastGET } from "./forecast-local.ts";

const owner = process.env.FORECAST_DEMO_OWNER;
if (!owner?.trim()) throw new Error("Set FORECAST_DEMO_OWNER to the test account ID.");
const record = {
  owner,
  input: readFileSync("forecast-worker/sample.json", "utf8"),
  answer: JSON.parse(readFileSync(0, "utf8")),
  comparison: JSON.parse(readFileSync("forecast-worker/review/comparison.json", "utf8")),
};

// Offline smoke check for the unmodified sample. No listener or sign-in.
const text = JSON.stringify(record);
const GET = localForecastGET(text, async () => ({ owner, stock: 350 }));
const response = await GET(new Request("https://app.invalid/api/forecast-demo"));
if (!response.ok) throw new Error("Check the saved result, sample.json and review/comparison.json.");
writeFileSync("forecast-worker/local.json", text, { flag: "wx", mode: 0o600 });
console.log(await response.text());
