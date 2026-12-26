// Run in a private demo folder alongside the generated client and invoice worker.
import { createClient, toRequestInit } from "./gen/.kubb/client.ts";
import { confirmInvoice, getInvoice, submitInvoice } from "./gen/clients/index.ts";

const [, , action, ...extra] = process.argv;
if (extra.length || (action !== undefined && action !== "submit"))
  throw new Error("Use submit once. Omit it to check the saved request.");

const invoice = { id: "november", cents: [50, 75, 125] };
const route = "./invoice-worker/route.mjs";
const { handleInvoiceRequest } = await import(route);
const lost = new Error("Simulated loss of the submission reply.");
const client = createClient({
  baseURL: "https://invoices.invalid",
  retry: false,
  async transport(config) {
    const request = new Request(config.url, toRequestInit(config));
    const response: Response = await handleInvoiceRequest(request, "local-demo");
    if (request.method === "POST" && response.status === 202) throw lost;
    return response;
  },
});

if (action === "submit") {
  try {
    const sent = await submitInvoice({ client, body: invoice, throwOnError: false });
    if (sent.status !== 503 || !sent.error || !("error" in sent.error) || sent.error.error !== "save_unknown")
      throw new Error("Unexpected submission reply. Check the saved request before taking further action.");
  } catch (error) {
    if (error !== lost) throw error;
    console.log(lost.message);
  }
}

// On restart, confirm the same account, ID and amounts. This POST never creates a job.
const check = await confirmInvoice({ client, body: invoice, throwOnError: false });
if (check.status === 409) throw new Error("Conflicting invoice. Do not read the older result.");
if (check.status !== 200 || check.data.statusUrl !== "/invoices/" + invoice.id ||
    check.response.headers.get("location") !== check.data.statusUrl ||
    (check.data.status !== "pending" && check.data.status !== "succeeded"))
  throw new Error("Unconfirmed. Keep the original account and input. Do not resubmit.");

const read = await getInvoice({ client, path: { id: invoice.id } });
// Switch on Kubb's top-level status. Only the 200 branch has a result.
if (read.status === 202 && read.data.status === "pending" && check.data.status === "pending") {
  console.log("202 pending");
} else if (read.status === 200 && read.data.status === "succeeded") {
  const { count, total } = read.data.result;
  if (count !== invoice.cents.length || total !== invoice.cents.reduce((sum, n) => sum + n, 0))
    throw new Error("Unexpected invoice total.");
  console.log(`200 succeeded: ${count} amounts, ${total} cents`);
} else {
  throw new Error("Unexpected status. Keep the original invoice ID.");
}
