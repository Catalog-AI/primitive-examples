import "server-only";
import { Jobs } from "@primitivesystemsdev/sdk";
import { Pool } from "pg";
import { createClient } from "@/lib/supabase/server";
import { routes } from "./routes.mts";
import { prepareForecast } from "./sdk/forecast-proposal.mts";
import { readForecast } from "./sdk/forecast-status.mts";
import { forecastStore } from "./sdk/forecast-store.mts";
import { submitForecast } from "./sdk/forecast-submit.mts";
import input from "./sdk/forecast/input.json";

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing forecast setting " + name);
  return value;
}

const processState = globalThis as typeof globalThis & { forecastPool?: Pool };

function database() {
  if (!processState.forecastPool) {
    const pool = new Pool({
      connectionString: required("FORECAST_DATABASE_URL"),
      max: 2,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
    });
    pool.on("error", () => console.error("Forecast database connection closed"));
    processState.forecastPool = pool;
  }
  const pool = processState.forecastPool;
  return forecastStore((sql, values) => pool.query(sql, values));
}

function reader() {
  return new Jobs({ baseUrl: required("JOBS_API_URL"), apiKey: required("JOBS_READ_KEY"), retries: 0 });
}

export function forecastRoutes() {
  return routes({
    origin: required("APP_ORIGIN"),
    allowedUser: required("FORECAST_USER_ID"),
    createClient,
    app: {
      async review(owner) {
        const read = reader();
        const workspaceId = required("JOBS_WORKSPACE_ID");
        const projectId = required("JOBS_PROJECT_ID");
        const environment = required("JOBS_ENVIRONMENT");
        const budget = required("FORECAST_MAX_MICRO_USD");
        if (!/^\d+$/.test(budget)) throw new Error("Invalid forecast limit");
        const target = {
          baseUrl: read.baseUrl, workspaceId, projectId, environment,
          versionId: required("FORECAST_VERSION_ID"),
          maxMicroUsd: Number(budget),
        };
        const { proposal, review } = await prepareForecast(read, target, input);
        const db = database();
        const id = await db.propose(owner, proposal);
        const saved = await db.store.pending(owner, id);
        const fields = ["payload", "versionId", "baseUrl", "workspaceId", "projectId", "environment", "maxMicroUsd"] as const;
        if (!saved || fields.some(field => saved[field] !== proposal[field]) ||
            saved.payload !== review.payload || saved.versionId !== review.versionId ||
            saved.maxMicroUsd !== Math.max(review.costMicroUsd, review.maxCreditMicroUsd))
          throw new Error("Saved review changed");
        return { id, workspaceId, projectId, environment, ...review, sharedCapMicroUsd: saved.maxMicroUsd };
      },
      approve(owner, id) {
        return submitForecast(owner, id, database().store, {
          baseUrl: reader().baseUrl, apiKey: required("JOBS_RUN_KEY"),
        });
      },
      status(owner, id) {
        return readForecast(owner, id, database().find, reader());
      },
    },
  });
}
