// Scripted model turns and synthetic data shared by test.ts and receipt-demo.ts.
import assert from 'node:assert/strict';
import { generateText, type ModelMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { inventoryRequest, Target } from './inventory-tools.ts';

export const target: Target = {
  project: 'demo',
  environment: 'production',
  inventoryVersion: 'version-1',
  budgetRevision: 'budget-1',
};
export const input = { seed: 41, stock: 300, trials: 100000 };
export const output = { trials: 100000, stockouts: 49415, totalShortfall: 1319085 };

// Static protocol fixtures. The AI SDK does the actual approval and tool dispatch.
export function turn(name?: string, args: object = input) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: name
        ? [
            {
              type: 'tool-call',
              toolCallId: 'call1',
              toolName: name,
              input: JSON.stringify(args),
            },
          ]
        : [{ type: 'text', text: 'Done' }],
      finishReason: { unified: name ? 'tool-calls' : 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 0, text: 0, reasoning: 0 },
      },
      warnings: [],
    }),
  });
}

// First turn. The returned function resumes the saved chat, optionally with a
// reconstructed request, and returns the prompt containing the tool result.
export async function propose(
  request: ReturnType<typeof inventoryRequest>,
  args = input,
) {
  const messages: ModelMessage[] = [
    { role: 'user', content: 'Run the saved simulation' },
  ];
  const result = await generateText({
    model: turn('submitInventory', args),
    ...request.settings(),
    messages,
  });
  const approval = result.content.find(
    (p) => p.type === 'tool-approval-request',
  );
  assert.ok(approval);
  const saved = JSON.stringify([...messages, ...result.response.messages]);
  return async (approved: boolean, confirmedId?: string, resumed = request) => {
    const model = turn();
    await generateText({
      model,
      ...resumed.settings(confirmedId),
      messages: [
        ...(JSON.parse(saved) as ModelMessage[]),
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: approval.approvalId,
              approved,
            },
          ],
        },
      ],
    });
    return JSON.stringify(model.doGenerateCalls[0].prompt);
  };
}
