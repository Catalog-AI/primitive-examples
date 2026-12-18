import path from "node:path";
export default {
  poweredByHeader: false,
  devIndicators: false,
  turbopack: { root: path.resolve(import.meta.dirname, "..") },
  serverExternalPackages: ["@primitivesystems/sdk"],
};
