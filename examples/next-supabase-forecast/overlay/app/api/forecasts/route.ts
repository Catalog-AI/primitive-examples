import { forecastRoutes } from "@/lib/primitive-forecast/server";

export function POST(request: Request) {
  return forecastRoutes().review(request);
}
