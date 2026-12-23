import { createHash } from "node:crypto";
import job from "../../jobs/link-review.ts";

// Keep a stable ordering. A new edition must never reinterpret old positions.
export const notes = [
  { title: "Packing for dawn", tags: ["camera", "weather", "light"], links: [1] },
  { title: "Rain on the trail", tags: ["weather", "camera", "light"], links: [] },
  { title: "Night portraits", tags: ["light", "portrait", "tripod"], links: [] },
  { title: "Window light", tags: ["portrait", "light"], links: [] },
  { title: "A steady portrait", tags: ["tripod", "light", "portrait"], links: [] },
  { title: "Printing a contact sheet", tags: ["paper", "printer"], links: [] },
];
const topics = [...new Set(notes.flatMap(n => n.tags))];
export const input = job.input.parse({
  pages: notes.map(n => ({ topics: n.tags.map(t => topics.indexOf(t)), links: n.links })),
});
export const revision = createHash("sha256").update(JSON.stringify(notes)).digest("hex");

export function suggestion(output) {
  if (output?.count !== notes.length) throw new Error("Wrong edition");
  if (output.best === null) return null;
  const { a, b, shared } = output.best;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || a >= b || b >= notes.length ||
      notes[a].links.includes(b) || notes[b].links.includes(a)) throw new Error("Invalid pair");
  const tags = notes[a].tags.filter(t => notes[b].tags.includes(t));
  if (tags.length < 2 || shared !== tags.length) throw new Error("Invalid overlap");
  return { left: notes[a].title, right: notes[b].title, tags };
}
