import { forecastRoutes } from "@/lib/primitive-forecast/server";

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return forecastRoutes().approve(request, context);
}
