export default {
  invoice: {
    input: "./openapi.json",
    output: {
      target: "./invoice.ts",
      mode: "single",
      client: "fetch",
      override: {
        fetch: {
          includeHttpResponseReturnType: true, // Keep status, data and headers.
          httpClientInjection: "factory", // Give each client its own local fetch.
        },
      },
    },
  },
};
