import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

function secure(reply) {
  reply.headers.set("Cache-Control", "private, no-store");
  reply.headers.set("X-Content-Type-Options", "nosniff");
  reply.headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  return reply;
}
const empty = (status) => secure(new Response(null, { status }));

// Load the private files with Node. The queue client needs its sibling worker on disk.
function load(folder, name) {
  const url = pathToFileURL(join(folder, name));
  return import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url.href);
}

// All three hooks run on the server. Session lookups must reflect revocations.
export function statementRoute({ database, readSession, canSubmit }) {
  return async function handle(request, { params }) {
    try {
      const { account, revision } = await params;
      const session = await readSession(request);
      const { sessionId, viewerId, accountId } = session ?? {};
      if (![sessionId, viewerId, accountId].every((s) => typeof s === "string" && s.trim())) {
        return empty(401);
      }
      if (account !== accountId) return empty(404);
      if (request.method === "POST") {
        const origin = process.env.STATEMENT_ORIGIN;
        if (!origin || origin === "null" || request.headers.get("origin") !== origin) return empty(403);
        if (await canSubmit(request, { sessionId, viewerId, account, revision }) !== true) return empty(403);
      }

      const folder = process.env.STATEMENT_PDF_DIR;
      if (!folder || !isAbsolute(folder)) return empty(503);
      const { statementResponse } = await load(folder, "local.mts");
      const { sqliteStatementLoader } = await load(folder, "sqlite-loader.mjs");
      const snapshot = sqliteStatementLoader(await database(), { viewerId, account, revision });

      // The renderer calls this again just before it releases the completed PDF.
      return secure(await statementResponse(request.method, async () => {
        const current = await readSession(request);
        if (current?.sessionId !== sessionId || current.viewerId !== viewerId ||
            current.accountId !== accountId) return null;
        return snapshot();
      }));
    } catch {
      return empty(503);
    }
  };
}
