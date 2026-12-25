/** One globally unique server-assigned key per owner and immutable approved revision. */
export type ApprovedJob = { key: string; input: Uint8Array };
export type JobResult = null | boolean | number | string | JobResult[] | { [name: string]: JobResult };

export type JobHandlerOptions = {
  /**
   * Authenticate the request and check the owner and revision every time.
   * For "save", also verify approval and CSRF. Return null to deny access.
   * Supply the exact validated JSON bytes from your store. Never read a request body here.
   */
  lookup(request: Request, action: "save" | "read"): ApprovedJob | null | Promise<ApprovedJob | null>;
  /** Validate the worker result and return only the JSON fields a reader can see. Throw to refuse. */
  selectResult(value: unknown): JobResult | Promise<JobResult>;
};

/** Bodyless POST saves a request. GET only checks. Neither runs the calculation. */
export function createJobHandler(options: JobHandlerOptions): (request: Request) => Promise<Response>;
