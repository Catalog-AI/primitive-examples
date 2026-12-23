"use client";

import { useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { approvalTransport } from "./approval";

export function InventoryApproval({ saved, api }: { saved: UIMessage; api: string }) {
  const { messages, addToolApprovalResponse, sendMessage, status, error } = useChat({
    id: saved.id,
    messages: [saved],
    transport: approvalTransport(api),
  });
  const part = messages.at(-1)?.parts[0];
  if (part?.type !== "tool-simulateInventory") return null;

  async function decide(id: string, approved: boolean) {
    await addToolApprovalResponse({ id, approved });
    await sendMessage();
  }

  return (
    <section aria-label="Inventory simulation">
      <h2>30-day inventory simulation</h2>
      <p>Request <code>{saved.id}</code></p>
      <pre>{JSON.stringify(part.input, null, 2)}</pre>
      {part.state === "approval-requested" && (
        <>
          <button type="button" disabled={status !== "ready"}
            onClick={() => decide(part.approval.id, true)}>Run simulation</button>
          <button type="button" disabled={status !== "ready"}
            onClick={() => decide(part.approval.id, false)}>Decline</button>
        </>
      )}
      {part.state === "output-denied" && <p>Declined</p>}
      {part.state === "output-available" && <pre>{JSON.stringify(part.output, null, 2)}</pre>}
      {error && <p role="alert">Could not confirm the decision. Check the saved request before trying again.</p>}
      <button type="button" onClick={() => window.location.reload()}>Check saved request</button>
    </section>
  );
}
