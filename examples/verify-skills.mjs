import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { hash } from "node:crypto";
const site = "https://primitivesystems.dev";
const index = "/.well-known/agent-skills";
async function read(path) {
  const response = await fetch(site + path, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, path);
  return Buffer.from(await response.arrayBuffer());
}
const { skills } = JSON.parse(await read(index + "/index.json"));
for (const name of ["primitive-background-jobs", "diagnose-job-retries"]) {
  const item = skills.find((s) => s.name === name);
  const route = index + "/" + name + "/SKILL.md";
  assert.equal(item.url, site + route);
  const bytes = await readFile(new URL("../skills/" + name + "/SKILL.md", import.meta.url));
  assert.equal("sha256:" + hash("sha256", bytes), item.digest);
  assert.deepEqual(await read(route), bytes);
  console.log(name, item.digest);
}
