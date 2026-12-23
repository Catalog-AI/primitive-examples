import { defineConfig } from "astro/config";
import node from "@astrojs/node";

export default defineConfig({
  output: "server",
  security: { allowedDomains: [{ protocol: "http", hostname: "127.0.0.1" }] },
  adapter: node({ mode: "middleware" }),
  // This demo serves plain HTTP on 127.0.0.1 only. Use secure cookies on HTTPS.
  session: { cookie: { name: "link-review", sameSite: "strict", secure: false }, ttl: 3600 },
  build: { inlineStylesheets: "always" },
});
