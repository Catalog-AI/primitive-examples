import "server-only";
import { Jobs, JobsError } from "@primitivesystems/sdk";
import { client as sql } from "@/lib/db/drizzle";
import { getUser } from "@/lib/db/queries";
import { validateInventory } from "./validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const job = "inventory-report";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const missing = () => json({ error: "Report not found" }, 404);

type Order = { id: string; stock: number; monthly: boolean };
type Report = {
  request_id: string;
  submission_id: string;
  run_id: string | null;
  seed: number;
  stock: number;
  trials: number;
  monthly: boolean;
  created_at: Date;
};

function connection() {
  const baseUrl = process.env.JOBS_API_URL;
  const apiKey = process.env.JOBS_API_KEY;
  const fixture =
    baseUrl?.match(/^http:\/\/127\.0\.0\.1:\d{1,5}$/) && apiKey === "fixture";
  if (
    !fixture &&
    (baseUrl !== "https://primitivesystems.dev" ||
      !apiKey ||
      apiKey === "fixture")
  )
    throw Error("Configure a server-only project key and origin");
  return new Jobs({ baseUrl, apiKey, retries: 0, timeoutMs: 5000 });
}

async function authenticated(work: (owner: number) => Promise<Response>) {
  if ((process.env.AUTH_SECRET?.length ?? 0) < 32)
    return json({ error: "Configure the starter's session secret" }, 503);
  try {
    const user = await getUser();
    if (!user) return json({ error: "Sign in" }, 401);
    return await work(user.id);
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      /^ERR_J(W[TS]|OSE)/.test(String(error.code))
    )
      return json({ error: "Sign in" }, 401);
    // Never send upstream responses, database errors or credentials to the browser.
    if (error instanceof JobsError && [402, 429].includes(error.status))
      return json(
        { error: "Submissions paused. Contact the operator." },
        error.status,
      );
    return json(
      { error: "Report unavailable. Check your saved requests." },
      503,
    );
  }
}

async function readOrder(request: Request): Promise<Order | null> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 256) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (
      !["id,stock", "id,monthly,stock"].includes(
        Object.keys(body).sort().join(","),
      ) ||
      ("monthly" in body && typeof body.monthly !== "boolean") ||
      typeof body.id !== "string" ||
      !uuid.test(body.id) ||
      !Number.isInteger(body.stock) ||
      body.stock < 0 ||
      body.stock > 10000
    )
      return null;
    return { id: body.id, stock: body.stock, monthly: body.monthly === true };
  } catch {
    return null;
  }
}

async function owned(owner: number, id: string) {
  const [report] = await sql<Report[]>`
    SELECT r.* FROM inventory_reports r
    JOIN team_members m ON m.id = r.membership_id AND m.user_id = r.owner_id
    JOIN users u ON u.id = r.owner_id AND u.deleted_at IS NULL
    WHERE r.request_id = ${id} AND r.owner_id = ${owner}`;
  return report;
}

export async function POST(request: Request) {
  const origin = process.env.BASE_URL;
  if (!origin || request.headers.get("origin") !== origin)
    return json({ error: "Invalid origin" }, 403);
  return authenticated(async (owner) => {
    const order = await readOrder(request);
    if (!order)
      return json({ error: "Expected a request UUID and integer stock" }, 400);
    const { id, stock, monthly } = order;
    const jobs = connection();
    // Serialize each user's quota check. Never hold the transaction across an HTTP call.
    const limited = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(7021, ${owner}::integer)`;
      const [existing] =
        await tx`SELECT 1 FROM inventory_report_requests WHERE request_id = ${id}`;
      if (existing) return false;
      const [recent] = await tx`
        SELECT count(*)::int AS n FROM inventory_report_requests
        WHERE owner_id = ${owner} AND created_at > now() - interval '1 hour'`;
      if (recent.n >= 3) return true;
      await tx`
        INSERT INTO inventory_reports(request_id, owner_id, membership_id, stock, seed, trials, monthly)
        SELECT ${id}, ${owner}, id, ${stock}, 41, 100000, ${monthly} FROM team_members
        WHERE user_id = ${owner} ORDER BY id LIMIT 1
        ON CONFLICT (request_id) DO NOTHING`;
      return false;
    });
    if (limited)
      return json({ error: "Limit of three new reports per hour" }, 429);
    const report = await owned(owner, id);
    if (!report)
      return json(
        {
          error:
            "Request unavailable. Check your team access. A new simulation may use more credit.",
        },
        404,
      );
    if (report.stock !== stock || report.monthly !== monthly)
      return json({ error: "Request already used" }, 409);
    if (!report.run_id) {
      const receipt = await jobs.runs.create(job, {
        input: {
          seed: report.seed,
          stock: report.stock,
          trials: report.trials,
          ...(report.monthly ? { monthly: true } : {}),
        },
        idempotencyKey: "inventory/" + report.submission_id,
      });
      if (
        receipt.job !== job ||
        typeof receipt.id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.id)
      )
        throw Error("Unexpected receipt");
      const [saved] = await sql`
        UPDATE inventory_reports SET run_id = ${receipt.id}
        WHERE submission_id = ${report.submission_id} AND owner_id = ${owner}
          AND (run_id IS NULL OR run_id = ${receipt.id}) RETURNING request_id`;
      if (!saved) throw Error("Conflicting receipt");
    }
    const saved = await owned(owner, id);
    if (!saved || report.submission_id !== saved.submission_id)
      return missing();
    return json({ id, status: "accepted" }, 202);
  });
}

export async function GET(request: Request) {
  return authenticated(async (owner) => {
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (id === null) {
      // Only a run ID saved by this app can link a completion to an owner.
      // Without the optional inbox the original polling path still works.
      const completion = process.env.PRIMITIVE_SIGNING_SECRET
        ? sql`(SELECT status FROM inventory_completions c WHERE c.run_id = r.run_id)`
        : sql`NULL::text`;
      const reports = await sql`
        SELECT r.request_id AS id, r.stock, r.monthly, r.created_at AS created,
               r.run_id IS NULL AS pending, ${completion} AS completion
        FROM inventory_reports r JOIN team_members m
        ON m.id = r.membership_id AND m.user_id = r.owner_id
        JOIN users u ON u.id = r.owner_id AND u.deleted_at IS NULL
        WHERE r.owner_id = ${owner} ORDER BY r.created_at DESC LIMIT 50`;
      return json({ reports });
    }
    if (!uuid.test(id)) return missing();
    const report = await owned(owner, id);
    if (!report) return missing();
    if (!report.run_id) return json({ id, status: "unconfirmed" }, 409);
    const jobs = connection();
    const run = await jobs.runs.get(report.run_id);
    if (run.id !== report.run_id || run.job !== job)
      throw Error("Unexpected run");
    const download = params.get("download") === "1";
    const expired = () =>
      json({ error: "CSV expired. Check your saved files." }, 410);
    const status = async (csv?: "listed" | "expired" | "unavailable") => {
      if ((await owned(owner, id))?.run_id !== run.id) return missing();
      if (download && csv === "expired") return expired();
      if (download && csv === "unavailable")
        return json(
          { error: "CSV unavailable. Check again or contact support." },
          503,
        );
      return json({ id, status: run.status, csv }, download ? 409 : 200);
    };
    if (run.status !== "succeeded") return status();
    if (!run.output || !run.artifacts?.length) {
      // Files can disappear before the run output. Older clients do not
      // declare the content deadline. Absence alone does not prove expiry.
      const deadline =
        "contentExpiresAt" in run && typeof run.contentExpiresAt === "string"
          ? Date.parse(run.contentExpiresAt)
          : NaN;
      return status(
        deadline <= Date.now() && !run.artifacts?.length && !run.output
          ? "expired"
          : "unavailable",
      );
    }
    const [file] = run.artifacts;
    if (
      run.artifacts.length !== 1 ||
      file.name !== "inventory.csv" ||
      file.contentType !== "text/csv" ||
      typeof file.digest !== "string" ||
      !/^[0-9a-f]{64}$/.test(file.digest) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 1 ||
      file.size > (report.monthly ? 3 * 1024 * 1024 : 1024) ||
      typeof run.output !== "object" ||
      !("artifactId" in run.output) ||
      file.id !== run.output.artifactId
    )
      throw Error("Unexpected artifact");
    const expires = Date.parse(file.expiresAt);
    if (!Number.isFinite(expires)) throw Error("Unexpected file expiry");
    if (expires <= Date.now()) return status("expired");
    if (!download) return status("listed");
    const bytes = await jobs.artifacts.downloadVerified(file).catch((error) => {
      if (
        error instanceof JobsError &&
        [404, 410].includes(error.status) &&
        expires <= Date.now()
      )
        return null;
      throw error;
    });
    if (!bytes) return status("expired");
    validateInventory(bytes, report);
    // Recheck the owner and saved inputs after waiting for the bytes.
    const current = await owned(owner, id);
    if (
      current?.run_id !== run.id ||
      current.submission_id !== report.submission_id ||
      current.stock !== report.stock ||
      current.trials !== report.trials ||
      current.seed !== report.seed ||
      current.monthly !== report.monthly
    )
      return missing();
    if (expires <= Date.now()) return expired();
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...headers,
        "Content-Type": "text/csv",
        "Content-Disposition": 'attachment; filename="inventory.csv"',
      },
    });
  });
}
