// Server command for one fixed, authorized window. With no arguments it
// reads only Postgres. --advance-approved can spend credit on approved days.
import { Jobs } from "@primitivesystems/sdk";
import postgres from "postgres";
import { z } from "zod";
import { dailyReport } from "./daily-inventory.mjs";
import { runOnce } from "./report-once.mjs";

const id = z.int32().positive();
const windowConfig = z.strictObject({
  who: z.strictObject({ user: id, team: id, membership: id }),
  from: z.iso.date(),
  through: z.iso.date(),
});

function inputs(advance) {
  const { POSTGRES_URL, INVENTORY_WINDOW, JOBS_API_URL, JOBS_API_KEY } =
    process.env;
  const db = new URL(POSTGRES_URL);
  if (
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    (!db.hostname && !process.env.PGHOST?.startsWith("/"))
  )
    throw Error("Check POSTGRES_URL");
  const range = windowConfig.parse(JSON.parse(INVENTORY_WINDOW));
  const span = Date.parse(range.through) - Date.parse(range.from);
  if (range.from < "2000-01-01" || span < 0 || span > 30 * 86400000)
    throw Error("Check the 1 to 31 day window");

  let jobs;
  if (advance) {
    if (
      JOBS_API_URL !== "https://primitivesystems.dev" ||
      !/^[!-~]+$/.test(JOBS_API_KEY ?? "")
    )
      throw Error("Check Jobs configuration");
    jobs = new Jobs({
      baseUrl: JOBS_API_URL,
      apiKey: JOBS_API_KEY,
      retries: 0,
      timeoutMs: 5000,
    });
  }
  const sql = postgres(POSTGRES_URL, {
    max: 1,
    connect_timeout: 5,
    connection: { statement_timeout: 5000 },
    onnotice() {},
  });
  return { ...range, sql, jobs, close: () => sql.end({ timeout: 5 }) };
}

async function main(args) {
  const advance = args.length === 1 && args[0] === "--advance-approved";
  let config;
  try {
    if (args.length && !advance) throw Error("Unexpected arguments");
    config = inputs(advance);
  } catch {
    return { state: "invalid_config", exitCode: 1 };
  }
  const read = (sql, _jobs, who, from, through) =>
    dailyReport(sql, who, from, through);
  return runOnce(() => config, advance ? {} : { advance: read });
}

const { state, exitCode } = await main(process.argv.slice(2));
console.log(state);
process.exitCode = exitCode;
