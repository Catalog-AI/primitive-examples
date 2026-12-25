import { approveForecastRoute, forecastStatusRoute, INTENT_HEADER } from "./sdk/forecast-next.mts";
import type { ForecastReview } from "./sdk/forecast-proposal.mts";

export type Review = ForecastReview & {
  id: string;
  workspaceId: string;
  projectId: string;
  environment: string;
  sharedCapMicroUsd: number;
};

type Identity = { data: { user: { id: string } | null }; error: unknown };
type Options = {
  origin: string;
  allowedUser: string;
  createClient: () => Promise<{ auth: { getUser(): Promise<Identity> } }>;
  app: {
    review(owner: string): Promise<Review>;
    approve(owner: string, id: string): Promise<Response>;
    status(owner: string, id: string): Promise<Response>;
  };
};

export function routes({ origin, allowedUser, createClient, app }: Options) {
  async function authorize() {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    const id = data?.user?.id;
    return !error && id && id === allowedUser ? id : null;
  }

  // The SDK also validates the configured origin when these handlers are created.
  const approve = approveForecastRoute({ origin, authorize, app }).POST;
  const status = forecastStatusRoute({ origin, authorize, app }).GET;
  const reply = (status: number, body: unknown) =>
    Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

  async function review(request: Request) {
    if (request.method !== "POST") return reply(405, { state: "method_not_allowed" });
    if (request.headers.get("origin") !== origin || request.headers.get(INTENT_HEADER) !== "review")
      return reply(403, { state: "forbidden" });
    try {
      const owner = await authorize();
      return owner ? reply(201, await app.review(owner)) : reply(404, { state: "not_found" });
    } catch {
      return reply(503, { state: "unavailable" });
    }
  }

  return { review, approve, status };
}
