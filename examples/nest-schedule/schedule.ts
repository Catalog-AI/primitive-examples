import { Inject, Injectable } from "@nestjs/common";
import { OnOneInstance } from "@nestjs/locks";
import { Cron } from "@nestjs/schedule";
import { Jobs } from "@primitivesystemsdev/sdk";
import { DatabaseSync } from "node:sqlite";
import job from "./shift.js";

export const schema = `
  CREATE TABLE plans (
    requestKey TEXT PRIMARY KEY, workspace TEXT NOT NULL, project TEXT NOT NULL,
    environment TEXT NOT NULL, version TEXT NOT NULL,
    orders INTEGER NOT NULL, minutes INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('approved', 'uncertain', 'saved')),
    runId TEXT,
    CHECK ((state = 'saved') = (runId IS NOT NULL))
  ) STRICT;
  CREATE TRIGGER freeze_plan BEFORE UPDATE OF
    requestKey, workspace, project, environment, version, orders, minutes ON plans
  BEGIN SELECT RAISE(ABORT, 'Approve a new revision instead'); END;
`;

@Injectable()
export class ShiftSchedule {
  constructor(
    private db: DatabaseSync,
    private jobs: Jobs,
    @Inject("SHIFT_KEY") private key: string,
  ) {}

  // Leave the timer off. The test fires the registered job explicitly.
  @Cron("0 2 * * *", { name: "shift", timeZone: "UTC", disabled: true, waitForCompletion: true })
  @OnOneInstance({ key: "packing:shift" })
  async submit() {
    const plan = this.db.prepare(
      "SELECT * FROM plans WHERE requestKey = ? AND state = 'approved'",
    ).get(this.key);
    if (!plan) return;
    const input = job.input.parse({ orders: plan.orders, minutes: plan.minutes });
    const me = await this.jobs.me();
    if (me.workspaceId !== plan.workspace || me.projectId !== plan.project ||
        me.environment !== plan.environment || !me.scopes.includes("read") ||
        !me.scopes.includes("run")) throw Error("Check project and scopes");
    const target = (await this.jobs.jobs.list()).items.find(item => item.name === job.name);
    if (target?.activeVersionId !== plan.version) throw Error("Job version changed");

    // Commit before submitting the calculation. A crash or a lost reply leaves a
    // decision for the operator, even if a different instance owns the next tick.
    if (this.db.isTransaction) throw Error("Use a dedicated autocommit connection");
    const claim = this.db.prepare(`UPDATE plans SET state = 'uncertain'
      WHERE requestKey = ? AND state = 'approved'`);
    if (!claim.run(this.key).changes) return;

    const receipt = await this.jobs.runs.create(job.name, {
      input, idempotencyKey: this.key,
    });
    if (receipt.job !== job.name || receipt.versionId !== plan.version || !receipt.id) {
      throw Error("Unexpected receipt");
    }
    const saved = this.db.prepare(`UPDATE plans SET runId = ?, state = 'saved'
      WHERE requestKey = ? AND state = 'uncertain'`).run(receipt.id, this.key);
    if (!saved.changes) throw Error("Reconcile this receipt before retrying");
  }
}
