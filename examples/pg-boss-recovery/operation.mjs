import { createHash } from "node:crypto";

// Only these three fields are accepted. Include every effect-relevant field
// in the fingerprint. Job IDs and attempt numbers never enter either value.
export function identify(input) {
  const id = /^[a-z0-9-]{1,40}$/;
  const { tenant, shipment, grams } = input;
  if (Object.keys(input).length !== 3 || typeof tenant !== "string" || !id.test(tenant) ||
      typeof shipment !== "string" || !id.test(shipment) || !Number.isSafeInteger(grams) || grams < 1 || grams > 1000000) {
    throw new Error("invalid shipment");
  }
  const key = `label-v1:${tenant}:${shipment}`;
  const digest = createHash("sha256").update(JSON.stringify([key, grams])).digest("hex");
  return { key, digest };
}
