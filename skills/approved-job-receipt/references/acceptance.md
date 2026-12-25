# Acceptance checks

Add these to the app's tests with synthetic data and a fake queue or provider.

- Save a yes and stop before submission. Reopen the app. Verify zero sends, then have two continuations race for the same request. Expect one send.
- Open a continuation before registering the approval. After registration, try that continuation without the approval ID, then with a different ID. Expect zero sends.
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

With permission to download dependencies and run local code, open `ai-sdk-worker/` in the [reviewed checkout](https://github.com/primitivesystemsdev/examples/tree/3d57975dd4b72f6430b445cda3bc326e1e162a0c/ai-sdk-worker). Use Node 24.20+ on the 24.x line. The skill archive alone contains no runnable demo.

```sh
npm ci --ignore-scripts &&
npm run check &&
npm test &&
node decision-demo.ts
```

Expect all commands to exit 0. The app saves the proposal in one process and the decision in a second. The third sends the request and loses the reply. The fourth reopens the same chat. Expect `submission_unknown` and one POST across all four processes.

The model, decision and provider replies are scripted. The demo removes its temporary files. It checks neither your app's sign-in nor a real provider's billing or deduplication.
