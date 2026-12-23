import { requestJobChecked, readJobResult } from "./first-job/client.mjs";

// Synthetic grid coordinates. Everyone sees the same two public routes.
const stops = [
  [2, 8], [8, 1], [3, 9], [6, 2], [1, 7], [8, 8], [5, 3], [3, 1],
  [9, 5], [4, 6], [2, 2], [6, 8], [7, 4], [9, 9], [5, 7], [1, 4],
];

async function checkRoute(count) {
  if (count !== 12 && count !== 16) throw new Error("Choose 12 or 16 stops.");
  // A repeated Method must use the same ID and the same input bytes.
  const id = "round-trip-v1-" + count;
  const bytes = Buffer.from(JSON.stringify(stops.slice(0, count)));
  const saved = await requestJobChecked(id, bytes);
  if (!saved.ok) {
    if (saved.outcome === "conflict") return { status: "conflict" };
    throw new Error("Unconfirmed route.");
  }
  if (saved.receipt.status === "pending") return { status: "pending" };
  const result = await readJobResult(saved.receipt);
  if (!result.ok) throw new Error("Unconfirmed result.");
  return { status: "ready", trip: result.value };
}

console.log(JSON.stringify(await checkRoute(Number(process.argv[2]))));
