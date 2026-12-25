// Server only. Checks a stored trial. Never prepares or submits one.
import { Hono } from "hono";
import { forecastGET, type Query } from "../bring-a-job/forecast-route.ts";

type Authorize = Parameters<typeof forecastGET>[1];

export function hostedForecastRoutes(query: Query, authorize: Authorize) {
  const check = forecastGET(query, authorize);
  const routes = new Hono();
  routes.get("/:id", (c) => {
    // Hono sends HEAD to GET handlers. Stop it before auth, storage or the SDK.
    if (c.req.raw.method !== "GET") {
      return c.body(null, 405, { Allow: "GET", "Cache-Control": "private, no-store" });
    }
    return check(c.req.raw, { params: Promise.resolve({ id: c.req.param("id") }) });
  });
  return routes;
}
