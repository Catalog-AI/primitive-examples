import { HttpError } from "wasp/server";
import { checkForecastJob as queue, type CheckForecastJob } from "wasp/server/jobs";
import type { ListForecasts, RequestForecast } from "wasp/server/operations";
import { z } from "zod";
import { authorized, checkOne, list, request } from "./store";

const command = z.strictObject({
  engine: z.enum(["local", "hosted"]),
  recheck: z.uuid().optional(),
});

export const requestForecast: RequestForecast<z.infer<typeof command>, void> = async (
  value,
  { user, entities },
) => {
  if (!user) throw new HttpError(401);
  if (!(await authorized(entities, user))) throw new HttpError(403);
  const parsed = command.safeParse(value);
  if (!parsed.success) throw new HttpError(400);
  const { engine, recheck } = parsed.data;
  const decision = await request(entities, user.id, engine, recheck);
  if (decision === "existing") return;
  if (decision === "unavailable") {
    throw new HttpError(409, "Forecast unavailable for this target.");
  }
  // The minute schedule picks up the saved intent even if this submit fails.
  await queue.submit({}).catch(() => undefined);
};

export const listForecasts: ListForecasts<void, Awaited<ReturnType<typeof list>>> = async (
  _,
  { user, entities },
) => {
  if (!user) throw new HttpError(401);
  if (!(await authorized(entities, user))) throw new HttpError(403);
  return list(entities, user.id);
};

export const checkForecastJob: CheckForecastJob<never, void> = async (_, { entities }) =>
  checkOne(entities);
