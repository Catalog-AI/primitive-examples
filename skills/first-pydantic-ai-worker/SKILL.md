---
name: first-pydantic-ai-worker
license: MIT
description: Move a long calculation out of a Python Pydantic AI tool. Save one approved request, run it in a worker and let a new chat read the result or resume a deferred tool call after a restart.
---

# Run a Pydantic AI calculation after the chat closes

Trace the tool, its caller and the app's storage. Find out what needs to survive a restart.

- **A result for another chat.** Give the app a durable request ID. A fresh chat can use a read-only status tool scoped to the signed-in owner.
- **The same paused turn.** Also persist the conversation, completed tool results and the unresolved call. A receipt alone can't restore a tool that finished earlier in the turn.

A short calculation can stay inline. If the app already has a worker, reuse its queue and check its delivery and retry behavior. Otherwise use the app's database and a separate worker on a host that can keep it running. A local SQLite file works on one machine with persistent disk. On an ephemeral host, use durable storage accessible to both processes.

## Connect the tool to the worker

1. Select the owner, job and exact input revision in the app. Pass that selection through `RunContext`. Keep credentials and private input out of model arguments and returned tool text.
2. If the action needs approval, use the app's existing approval flow or a [deferred tool](https://pydantic.dev/docs/ai/tools-toolsets/deferred-tools/). With `CallDeferred`, include `DeferredToolRequests` in the agent's output types. Bind the pending call to the saved selection. Show the owner what will run, the data involved and any cost. A model response alone doesn't grant approval.
3. Recheck ownership and revision when the decision arrives. Reject a stale decision. Record an approval and the job in one transaction where possible. Use a unique key for the approved action so a repeated click can return the same receipt. If the queue lives elsewhere, commit an outbox record and have the sender reuse that key. Declining a new action queues nothing.
4. Decide what the tool promises. For a “start forecast” tool, resolve the deferred call with the saved request ID and state. For a “get forecast” tool, return a receipt to the app immediately and keep the call deferred until the result is ready. A receipt alone can't satisfy a tool that promised the numbers.
5. Let a separate process run the calculation against the approved input. Save the result before acknowledging completion. Design for a repeated delivery, especially if the handler has external effects.
6. Check the saved status with the current owner's permissions. A lost submission reply means the queue may have accepted the job. Reconcile by the original key before sending anything again. A missing completion reply calls for a result lookup. Share only the fields the owner allows.

## Resume a paused turn

Persist the [message history](https://pydantic.dev/docs/ai/core-concepts/message-history/) and deferred requests in private app storage before the original process exits. Keep results for tools that already ran. On resume, check the owner, revision, tool name, arguments and outstanding call ID. Pass the original messages as `message_history` and a `DeferredToolResults` entry keyed by that call ID as `deferred_tool_results`. If a completed sibling result is missing, stop and recover the saved turn. Replaying a whole batch can repeat side effects.

## Try it locally

[Review the Python example at this revision](https://github.com/primitivesystemsdev/examples/blob/3120bf31741b03071a64f2a081041d4d6667395a/python/CHAT.md). The [standalone ZIP and checksums](https://github.com/primitivesystemsdev/examples/releases/tag/pydantic-chat-3120bf31) include both paths. Check the archive SHA-256 against `48cdf0420f6f8336f362b164904ab4ca1fb567c60e7d15291d81573727533aa0`. Only download it if the user wants the example. Use a fresh directory and follow the extracted README with permission to install the pinned dependency. The demo uses synthetic data and Pydantic AI TestModel. A separate Python process runs 100,000 trials.

Try declining once, repeating an approval, discarding a worker's reply and checking from a new process. Verify that one approved job was saved, another owner can't read it, and the forecast stays private until the app opts in. For a resumed turn, the earlier read should still say `ready` when the requested job says `pending`.
