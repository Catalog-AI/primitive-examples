// Copy this file beside your Vitest config. No SDK is needed by the test runners.
import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { BaseSequencer } from "vitest/node";

export default class PlannedShards extends BaseSequencer {
  async shard(files) {
    const { root, shard, fileParallelism } = this.ctx.config;
    const path = process.env.VITEST_SHARD_PLAN;
    if (!path || fileParallelism || new Set(files.map((f) => f.project)).size !== 1) {
      throw Error("Set VITEST_SHARD_PLAN and use one project with --no-file-parallelism");
    }
    const { version, shards } = JSON.parse(readFileSync(path, "utf8"));
    const name = (file) => relative(root, file.moduleId).split(sep).join("/");
    const names = files.map(name);
    if (version !== 1 || !Array.isArray(shards) || shards.length !== shard.count ||
        !shards.every((group) => Array.isArray(group) && group.length) ||
        new Set(names).size !== names.length ||
        JSON.stringify(shards.flat().sort()) !== JSON.stringify(names.sort())) {
      throw Error("Shard count or file set changed. Rebuild the plan from full reports");
    }
    const mine = new Set(shards[shard.index - 1]);
    return files.filter((file) => mine.has(name(file)));
  }
}
