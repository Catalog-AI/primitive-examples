import { Hono } from "hono";
import { createJobHandler, type ApprovedJob } from "./forecast-worker/first-job/route.mjs";

type Shop<Session> = {
  getSession(request: Request): Promise<Session | null>;
  validCsrf(request: Request, session: Session): Promise<boolean>;
  // Read the current grant and the immutable snapshot for this owner and revision.
  findApproved(owner: string, revision: string, action: "save" | "read"): Promise<ApprovedJob | null>;
};

export function forecastRoutes<Session extends { userId: string }>(shop: Shop<Session>) {
  const routes = new Hono();
  routes.on(["GET", "POST"], "/:revision", (c) => {
    const revision = c.req.param("revision");
    let owner: string | undefined;
    const handle = createJobHandler({
      async lookup(request, action) {
        // Called again before a finished result leaves the server.
        const session = await shop.getSession(request);
        if (!session?.userId.trim() || (owner !== undefined && owner !== session.userId)) return null;
        owner = session.userId;
        if (action === "save" && (await shop.validCsrf(request, session)) !== true) return null;
        return shop.findApproved(owner, revision, action);
      },
      selectResult(value) {
        if (!value || typeof value !== "object" || !("stockouts" in value) || !("trials" in value)) {
          throw new Error("Missing forecast");
        }
        const { stockouts, trials } = value;
        if (
          typeof trials !== "number" || !Number.isSafeInteger(trials) || trials < 1 || trials > 1_000_000 ||
          typeof stockouts !== "number" || !Number.isSafeInteger(stockouts) || stockouts < 0 || stockouts > trials
        ) {
          throw new Error("Invalid counts");
        }
        return { stockoutPercent: Math.round(10_000 * stockouts / trials) / 100 };
      },
    });
    return handle(c.req.raw);
  });
  return routes;
}
