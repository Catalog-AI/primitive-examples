import { forecastRoutes } from "@/lib/primitive-forecast/server";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return forecastRoutes().status(request, context);
}
