// Copy beside invoice-worker/ in a private demo folder, then generate invoice.d.ts.
import createClient from "openapi-fetch";
import type { paths } from "./invoice.d.ts";

// This is a local, single-user exercise. No HTTP requests leave the process.
// A real server authenticates the caller and supplies their ID on both routes.
const route = "./invoice-worker/route.mjs";
const { handleInvoiceRequest } = await import(route);
const api = createClient<paths>({
  baseUrl: "https://invoices.invalid",
  fetch: (request) => handleInvoiceRequest(request, "local-demo"),
});

// Send exactly the same request on the second invocation. If the first response
// was lost, the 202 confirms which input the worker accepted before we poll.
const invoice = { id: "november", cents: [50, 75, 125] };
const saved = await api.POST("/invoices", { body: invoice });
if (saved.response.status === 409) throw new Error("That invoice ID has different input. Stop here.");
const location = `/invoices/${invoice.id}`;
if (
  saved.response.status !== 202 ||
  saved.response.headers.get("location") !== location ||
  saved.data?.statusUrl !== location
) {
  throw new Error("No confirmation. Check the request before retrying it unchanged.");
}

const { data, response } = await api.GET("/invoices/{id}", {
  params: { path: { id: invoice.id } },
});
if (response.status === 202 && data?.status === "pending") {
  console.log("Pending. Run the worker, then run this client again.");
} else if (response.status === 200 && data?.status === "succeeded") {
  console.log(`${data.result.count} amounts, ${data.result.total} cents`);
} else {
  throw new Error("The saved result is unavailable. Keep the same invoice ID.");
}
