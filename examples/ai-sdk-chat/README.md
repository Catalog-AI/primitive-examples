# Approve a background job in AI SDK Chat

The assistant proposes a 30-day inventory simulation. Close the chat as soon as you approve it. A separate Node process can finish the calculation and the next page load can show the result from SQLite. The demo uses a scripted provider, real AI SDK tool approval and the React chat transport. It needs no keys, network or running server after installation.

## Add it to an existing app

Use Node 24.20 or later on 24.x, npm, Git and a React app with a `tsconfig.json`. Tested with React 19.3.1, TypeScript 5.9.3, Node types 24.19.5, `ai@7.1.18`, `@ai-sdk/react@4.0.214` and `zod@4.6.7`. Use `@types/react` and `@types/node` in TypeScript apps. If the SDK and Zod are missing and these versions fit your app, install them explicitly.

```sh
npm install --ignore-scripts --save-exact ai@7.1.18 @ai-sdk/react@4.0.214 zod@4.6.7
```

Review the [files](https://github.com/primitivesystemsdev/examples/tree/main/examples/ai-sdk-chat) and [registry](https://github.com/primitivesystemsdev/examples/blob/main/registry.json). In Bash or Zsh from the app root, keep the `mkdir` guard. It stops before the installer if the name is taken. The CLI can otherwise write part of an item before prompting about a conflict.

```sh
mkdir -m 700 inventory-chat &&
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 add primitivesystemsdev/examples/ai-sdk-chat --yes &&
node inventory-chat/demo.mjs ask
```

The [GitHub installer](https://ui.shadcn.com/docs/registry/github) reads the default branch. Append `#` followed by a reviewed full commit SHA to the item address to pin it. This item puts files in `inventory-chat/` and leaves your app’s routes, scripts and dependencies alone. Inspect that directory before retrying a failed install.

## Close the chat and finish the job

Check the proposed seed (41), starting stock (300 units) and trial count (100,000). To run it, choose `approve`. To decline, substitute `deny`. A declined request stays closed.

```sh
node inventory-chat/demo.mjs approve
```

Switch terminals. `read` shows `queued` after approval, even if you missed the reply. `work` saves one result. Each command starts a new process.

```sh
node inventory-chat/demo.mjs read
node inventory-chat/demo.mjs work
node inventory-chat/demo.mjs read
```

Look for the same message ID and `done` with 49,415 stockouts and a total shortfall of 1,319,085 units. These are synthetic draws from the [inventory example](https://github.com/primitivesystemsdev/examples/blob/main/jobs/inventory.ts). A second `work` finds nothing. `ask` reopens this one saved action. Keep `inventory-chat/chat-demo.sqlite` private.

```sh
node --test inventory-chat/check.mjs
```

## Wire the panel into a chat

1. On your Node server, call `setup(db)` from `inventory.ts` once on a private persistent `node:sqlite` database. Use the same local file for the worker. Leave autocommit on.
2. Get the owner from the authenticated session. Check access to the chat and its saved action on every request. Allocate the action ID once per deliberate request. Use a new one for changed inputs. Keep these IDs and the original parameters in your app.
3. Only on a new explicit request, call `await panel.propose(model, input)`. The demo uses `demoModel()` and `sample` from `demo.mjs`. Substituting a live model can send the parameters to a provider and incur charges.
4. When opening the page, read the saved message on the server. Skip response caching and keep the approval panel separate from the conversation’s normal transport.

```tsx
const panel = inventoryChat(db, { owner: session.user.id, chat: chat.id, action: action.id });
const saved = panel.read();
return saved && (
  <InventoryApproval key={saved.id} saved={saved} api={action.approvalPath} />
);
```

5. In the app’s protected POST handler at that path, resolve the same scope again and enforce your usual request forgery protections. Return `panel.decide(await request.json())`. The panel sends only `{ id, approved }`. Return a generic error for invalid or stale decisions. On a lost response, reload the saved request before taking any further action.
6. Start `workNext(db)` in a separate process to handle one queued row. Check the saved request again to see the result. The worker can repeat interrupted arithmetic, and only the first completion updates the row. This assumes a single host, persistent storage and a calculation without external effects.

For the separate hosted-job pattern, see [save a run ID and recover a missing response](https://github.com/primitivesystemsdev/examples/tree/main/ai-sdk-worker).
