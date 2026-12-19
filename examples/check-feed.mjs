import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const feed = JSON.parse(await readFile(new URL("../feed.json", import.meta.url)));
assert.equal(feed.version, "https://jsonfeed.org/version/1.1");
assert(feed.items.length > 0);
const seen = new Set();
let previous = Infinity;
for (const entry of feed.items) {
  const instant = Date.parse(entry.date_published);
  assert(instant < previous && !seen.has(entry.id));
  seen.add(entry.id);
  previous = instant;
  assert(entry.title && entry.content_text);
  const [sha, ...path] = entry.url.slice((feed.home_page_url + "/blob/").length).split("/");
  assert(/^[0-9a-f]{40}$/.test(sha));
  assert.equal(entry.id, feed.home_page_url + "/commit/" + sha);
  assert.equal(entry.url, feed.home_page_url + "/blob/" + sha + "/" + path.join("/"));
  assert(
    path.every(part => /^[a-zA-Z0-9_-]+(?:\.md)?$/.test(part)) ||
    ["examples/worker-crash.mjs", "examples/hosted-export.mjs"].includes(path.join("/"))
  );
}
console.log("Verified", seen.size, "versioned examples");
