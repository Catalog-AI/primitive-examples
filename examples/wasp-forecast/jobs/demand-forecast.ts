import { defineJob } from "@primitivesystemsdev/sdk";
import { forecast, snapshot } from "./model.js";

export default defineJob({
  name: "demand-forecast",
  input: snapshot,
  timeoutSeconds: 60,
  maxAttempts: 2,
  async run(input) {
    return forecast(input);
  },
});
