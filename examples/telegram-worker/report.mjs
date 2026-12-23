import { hash } from "node:crypto";
import { readJobResult, requestJob } from "./first-job/client.mjs";

// The bot supplies both IDs after checking the chat. Only the counter count
// goes to the calculation. Repeating a command looks up the original bytes.
export async function report(botId, userId, counters) {
  const id = hash("sha256", `lunch-v1:${botId}:${userId}:${counters}`);
  const saved = await requestJob(id, Buffer.from(JSON.stringify(counters)));
  if (!saved.ok) return { status: "unknown" };
  if (saved.receipt.status === "pending") return { status: "pending" };

  const result = await readJobResult(saved.receipt);
  if (!result.ok) return { status: "unknown" };
  return { status: "ready", csv: result.value.csv, caption: result.value.caption };
}
