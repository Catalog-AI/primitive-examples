import type { Runner } from "./local";

// The local installation excludes the optional service client.
export function hosted(): Runner | undefined {
  return undefined;
}
