/** Pass an unread Web Request and a stable owner ID from your server session. */
export function handleInvoiceRequest(
  request: Request,
  owner: string | undefined,
): Promise<Response>;
