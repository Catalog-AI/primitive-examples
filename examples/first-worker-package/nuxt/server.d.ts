type ExportStatus =
  | { status: "invalid" | "pending" | "unknown" }
  | { status: "succeeded"; rows: number };

/** Save one approved request. Reuse the same ID and month after a lost reply. */
export function requestFirstExport(id: string, month: string): Promise<ExportStatus>;
/** Read a receipt without starting or saving a job. */
export function readFirstExport(id: string, month: string): Promise<ExportStatus>;
