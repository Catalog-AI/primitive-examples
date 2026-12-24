// Copy to the server side of the calling Render app. Never put the key in a browser.
import { pathToFileURL } from "node:url";

export async function invoice(action) {
  const { INVOICE_SAMPLE_ADDRESS: address, INVOICE_SAMPLE_KEY: key } = process.env;
  if (!key || key.length < 32 || !/^[a-z][a-z0-9-]*:10000$/.test(address ?? "")) {
    throw new Error("Set the internal hostname:10000 and the generated service key.");
  }
  if (action !== "submit" && action !== "check") throw new Error("Choose submit or check.");
  const reply = await fetch(`http://${address}/sample`, {
    method: action === "submit" ? "POST" : "GET",
    headers: { authorization: `Bearer ${key}` },
    redirect: "error",
    signal: AbortSignal.timeout(25_000),
  });
  if (!reply.ok) throw new Error(`Invoice service returned HTTP ${reply.status}.`);
  return reply.json();
}

// Existing web services can have a Node version that predates import.meta.main.
const direct = import.meta.main ?? (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href);
if (direct) console.log(await invoice(process.argv[2]));
