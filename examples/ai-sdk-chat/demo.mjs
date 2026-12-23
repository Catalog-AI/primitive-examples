import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Chat } from "@ai-sdk/react";
import { MockLanguageModelV4 } from "ai/test";
import { approvalTransport } from "./approval.ts";
import { inventoryChat, setup, workNext } from "./inventory.ts";

export const sample = { seed: 41, stock: 300, trials: 100000 };

// Script just the provider reply. The AI SDK handles the tool and approval.
export function demoModel(input = sample) {
  return new MockLanguageModelV4({
    doGenerate: {
      content: [{
        type: "tool-call", toolCallId: "simulate-1",
        toolName: "simulateInventory", input: JSON.stringify(input),
      }],
      finishReason: { unified: "tool-calls", raw: undefined },
      usage: { inputTokens: { total: 0 }, outputTokens: { total: 0 } },
      warnings: [],
    },
  });
}

if (import.meta.main) {
  const command = process.argv[2];
  if (process.argv.length !== 3 || !["ask", "approve", "deny", "work", "read"].includes(command)) {
    throw new Error("Choose ask, approve, deny, work or read");
  }
  const scope = { owner: "demo-user", chat: "warehouse", action: "month-one" };
  const file = join(import.meta.dirname, "chat-demo.sqlite");
  if (command !== "ask" && !existsSync(file)) throw new Error("Run ask first");
  process.umask(0o077);
  const db = new DatabaseSync(file, { readOnly: command === "read" });
  try {
    if (command === "ask") setup(db);
    const server = inventoryChat(db, scope);
    if (command === "ask") await server.propose(demoModel(), sample);
    if (command === "work") console.log(workNext(db) ? "Saved one forecast" : "No work saved");
    const saved = server.read();
    if (!saved) throw new Error("Run ask first");
    const chat = new Chat({
      id: saved.id,
      messages: [saved],
      // Route the SDK's real HTTP body and stream through memory.
      transport: approvalTransport("/approval", async (_url, init) =>
        server.decide(JSON.parse(init.body))),
    });
    if (command === "approve" || command === "deny") {
      const part = saved.parts[0];
      if (part.state !== "approval-requested") throw new Error("No decision pending. Run read");
      await chat.addToolApprovalResponse({ id: part.approval.id, approved: command === "approve" });
      await chat.sendMessage();
      if (chat.error) throw chat.error;
    }
    console.log(JSON.stringify(chat.messages.at(-1), null, 2));
  } finally {
    db.close();
  }
}
