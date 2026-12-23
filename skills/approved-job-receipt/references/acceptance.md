# Acceptance checks

Add these to the app's tests with synthetic data and a fake queue or provider.

- Deny the request, then replay the same approval ID. Nothing starts.
- Change the input or owner. Nothing starts and the other owner sees no data.
- Repeat the client action and approve twice concurrently. Expect one job and one submission. The second caller may see an unknown outcome until the receipt is saved.
- Switch project or environment. Access fails. Change the version or cost before approval. Require a fresh decision. For a mismatched receipt version, retain the run ID and withhold output.
- Try submitting inside a transaction the caller can roll back. Expect no network call before the claim commits.
- Simulate an explicit rejection. Show the refusal. If an earlier attempt lost its reply, keep the outcome unknown even if a later attempt was rejected.
- Drop a remote submission reply and replay the approval continuation. Expect an unknown outcome and one POST total, including SDK retries.
- Kill your own worker, expire its lease, then restart. The same job continues and the old attempt cannot save.
- Fail or time out every attempt. The owner sees a final state and attempts stop.
- Close the chat and restart the app. Read the result without a model call or new submission. Retry a failed lookup. Withhold mismatched runs and missing or malformed results.

## Optional example check

With permission to install packages, open `ai-sdk-worker` in a reviewed checkout of the pinned commit. Use Node 24.20+ on the 24.x line.

```sh
npm ci --ignore-scripts
npm run check
npm test
```

Require exit 0 from each command. The approval tests use scripted model turns and fake HTTP. They reopen SQLite but do not kill a process, run the calculation or contact a provider. Passing them does not verify your app.
