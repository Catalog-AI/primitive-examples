import { defineTask } from "nitro/task";
import { worker } from "../worker.ts";

export default defineTask({
  async run() {
    // Concurrent calls can share this run. The result belongs to the saved ID.
    return { result: await worker(["work-next"]) };
  },
});
