import { action, job, page, query, route, type Spec } from "@wasp.sh/spec";
import { ForecastPage } from "./ForecastPage" with { type: "ref" };
import {
  checkForecastJob,
  listForecasts,
  requestForecast,
} from "./operations" with { type: "ref" };

export const forecastSpec: Spec = [
  route("ForecastRoute", "/admin/forecast", page(ForecastPage, { authRequired: true })),
  action(requestForecast, { entities: ["User", "ForecastTicket"] }),
  query(listForecasts, { entities: ["User", "ForecastTicket"] }),
  job(checkForecastJob, {
    executor: "PgBoss",
    schedule: { cron: "* * * * *" },
    entities: ["User", "ForecastTicket"],
  }),
];
