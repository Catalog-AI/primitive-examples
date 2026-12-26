import { adapterOas } from "@kubb/adapter-oas";
import { pluginFetch } from "@kubb/plugin-fetch";
import { pluginTs } from "@kubb/plugin-ts";
import { defineConfig } from "kubb/config";

export default defineConfig({
  input: "./openapi.json",
  output: { path: "./gen", format: false, lint: false },
  // Invoice totals are bounded at 100 billion cents, within safe JS integers.
  adapter: adapterOas({ integerType: "number" }),
  plugins: [
    pluginTs({ operations: "export", output: { path: "models", mode: "directory" } }),
    pluginFetch({ output: { path: "clients", mode: "directory", barrel: { type: "named" } } }),
  ],
});
