import client from "./orval.config.mjs";

export default {
  ...client,
  validators: {
    input: "./openapi.json",
    output: {
      target: "./invoice.zod.ts",
      mode: "single",
      client: "zod",
      override: {
        zod: {
          strict: { body: true, response: true },
          generateEachHttpStatus: true, // GET 202 and GET 200 have different bodies.
        },
      },
    },
  },
};
