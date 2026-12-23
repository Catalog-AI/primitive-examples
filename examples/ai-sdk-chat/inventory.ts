import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  createUIMessageStream, createUIMessageStreamResponse, generateText, tool,
  type LanguageModel, type UIMessage,
} from "ai";
import { z } from "zod";

const inputSchema = z.strictObject({
  seed: z.int().min(1).max(2147483646),
  stock: z.int().min(0).max(10000),
  trials: z.int().min(1).max(1000000),
});
const decision = z.strictObject({ id: z.string().min(1), approved: z.boolean() });

export function setup(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_requests (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, chat TEXT NOT NULL, action TEXT NOT NULL,
    approval TEXT UNIQUE NOT NULL, call TEXT NOT NULL, input TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('pending','denied','queued','done')),
    result TEXT, UNIQUE(owner, chat, action)
  )`);
}

type Row = {
  id: string; approval: string; call: string; input: string;
  state: "pending" | "denied" | "queued" | "done"; result: string | null;
};

// Resolve all three IDs from the authenticated session and the app's saved action.
export function inventoryChat(db: DatabaseSync, scope: {
  owner: string; chat: string; action: string;
}) {
  const key = [scope.owner, scope.chat, scope.action];
  if (key.some(id => typeof id !== "string" || !id.trim() || id.includes("\0"))) {
    throw new Error("Missing app identity");
  }
  function row() {
    return db.prepare(`SELECT * FROM inventory_requests
      WHERE owner=? AND chat=? AND action=?`).get(...key) as Row | undefined;
  }

  function read(): UIMessage | null {
    const saved = row();
    if (!saved) return null;
    const part = {
      type: "tool-simulateInventory" as const,
      toolCallId: saved.call, input: JSON.parse(saved.input),
    };
    const id = saved.approval;
    const message = (part: UIMessage["parts"][number]): UIMessage =>
      ({ id: saved.id, role: "assistant", parts: [part] });
    if (saved.state === "pending") {
      return message({ ...part, state: "approval-requested", approval: { id } });
    }
    if (saved.state === "denied") {
      return message({ ...part, state: "output-denied", approval: { id, approved: false } });
    }
    return message({
      ...part, state: "output-available", approval: { id, approved: true },
      output: { state: saved.state, ...JSON.parse(saved.result ?? "{}") },
    });
  }

  async function propose(model: LanguageModel, input: unknown) {
    if (db.isTransaction) throw new Error("Use an autocommit connection");
    const payload = JSON.stringify(inputSchema.parse(input));
    if (!row()) {
      // This tool only proposes work. The decision commits the queue entry.
      const response = await generateText({
        model, prompt: `Simulate inventory with these parameters ${payload}`,
        tools: { simulateInventory: tool({ inputSchema }) },
        toolChoice: { type: "tool", toolName: "simulateInventory" },
        toolApproval: { simulateInventory: "user-approval" },
        maxRetries: 0,
      });
      const requests = response.content.filter(p => p.type === "tool-approval-request");
      const request = requests[0];
      if (requests.length !== 1 || response.toolCalls.length !== 1 || !request ||
          !request.approvalId || !request.toolCall.toolCallId.trim() || request.isAutomatic ||
          request.signature || request.toolCall.providerExecuted ||
          request.toolCall.dynamic || request.toolCall.toolName !== "simulateInventory" ||
          JSON.stringify(inputSchema.parse(request.toolCall.input)) !== payload) {
        throw new Error("Expected one matching approval request");
      }
      if (db.isTransaction) throw new Error("Use an autocommit connection");
      db.prepare(`INSERT INTO inventory_requests
        (id, owner, chat, action, approval, call, input, state)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
        ON CONFLICT(owner, chat, action) DO NOTHING`)
        .run(randomUUID(), ...key, request.approvalId, request.toolCall.toolCallId, payload);
    }
    if (row()?.input !== payload) throw new Error("Action already has different inputs");
    return read()!;
  }

  function decide(body: unknown) {
    const { id, approved } = decision.parse(body);
    if (db.isTransaction) throw new Error("Use an autocommit connection");
    const saved = db.prepare(`UPDATE inventory_requests SET state=?
      WHERE owner=? AND chat=? AND action=? AND approval=? AND state='pending'
      RETURNING call`).get(approved ? "queued" : "denied", ...key, id);
    if (!saved) throw new Error("No matching pending request");
    const toolCallId = String(saved.call);
    return createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute({ writer }) {
          writer.write(approved
            ? { type: "tool-output-available", toolCallId, output: { state: "queued" } }
            : { type: "tool-output-denied", toolCallId });
        },
      }),
    });
  }
  return { propose, decide, read };
}

// Run in a separate process. If it stops mid-calculation, the row stays queued.
// Duplicate computation is fine here because this simulation has no side effects.
export function workNext(db: DatabaseSync) {
  if (db.isTransaction) throw new Error("Use an autocommit connection");
  const saved = db.prepare(`SELECT id, input FROM inventory_requests
    WHERE state='queued' ORDER BY rowid LIMIT 1`).get() as Pick<Row, "id" | "input"> | undefined;
  if (!saved) return false;
  const { seed, stock, trials } = inputSchema.parse(JSON.parse(saved.input));
  // Same synthetic 30-day demand model as jobs/inventory.ts.
  let state = seed, stockouts = 0, totalShortfall = 0;
  for (let trial = 0; trial < trials; trial++) {
    let demand = 0;
    for (let day = 0; day < 30; day++) {
      state = (state * 48271) % 2147483647;
      demand += Math.floor((state * 21) / 2147483647);
    }
    if (demand > stock) {
      stockouts++;
      totalShortfall += demand - stock;
    }
  }
  const result = JSON.stringify({ trials, stockouts, totalShortfall });
  return db.prepare(`UPDATE inventory_requests SET state='done', result=?
    WHERE id=? AND state='queued'`).run(result, saved.id).changes === 1;
}
