import { defineTask } from "nitro/task";

export default defineTask({
  run({ payload }) {
    return { result: payload.site };
  },
});
