import { DefaultChatTransport } from "ai";

// Use a dedicated approval panel so ordinary chat messages never submit decisions.
export function approvalTransport(api: string, request?: typeof fetch) {
  return new DefaultChatTransport({
    api,
    ...(request ? { fetch: request } : {}),
    prepareSendMessagesRequest({ messages, trigger }) {
      const part = messages.at(-1)?.parts[0];
      if (trigger !== "submit-message" || part?.type !== "tool-simulateInventory" ||
          part.state !== "approval-responded") throw new Error("Decide on this forecast first");
      const { id, approved } = part.approval;
      return { body: { id, approved } };
    },
  });
}
