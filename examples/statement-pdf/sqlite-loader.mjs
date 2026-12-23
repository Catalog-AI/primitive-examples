// Pass this loader to statementResponse. The app owns the database and approves
// immutable revisions. Take viewerId from the authenticated session.
export function sqliteStatementLoader(db, { viewerId, account, revision }) {
  // A join that drops inaccessible sites could produce a partial statement.
  // Read all pages and their permissions together on every call.
  const pages = db.prepare(`
    SELECT s.month, s.page_count, p.page, p.code, p.received, p.picked, p.returns,
           EXISTS (
             SELECT 1 FROM site_access a
             WHERE a.viewer = ? AND a.account = p.account AND a.code = p.code
           ) AS allowed
    FROM approved_statements s
    JOIN statement_pages p USING (account, revision)
    WHERE s.account = ? AND s.revision = ?
    ORDER BY p.page
    LIMIT 51
  `);
  return async () => {
    if (![viewerId, account, revision].every((key) => typeof key === "string" && key.length)) return null;
    const rows = pages.all(viewerId, account, revision);
    // Read one past the 50-page limit so an oversized report cannot be truncated.
    if (
      !rows.length ||
      rows.length > 50 ||
      rows.length !== rows[0].page_count ||
      rows.some((row, i) => row.page !== i + 1 || row.allowed !== 1)
    ) {
      return null;
    }

    // Page and field order both contribute to the worker's request ID.
    return {
      month: rows[0].month,
      account,
      sites: rows.map(({ code, received, picked, returns }) => ({ code, received, picked, returns })),
    };
  };
}
