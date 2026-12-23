import { hash } from "node:crypto";

// Only the fields read from authenticate.webhook(request). The session can be
// absent after uninstall. This single-store example requires an active match.
type Delivery = {
  shop: string;
  session?: { shop: string };
  webhookType: string;
  webhookId: string;
  topic: string;
  handle?: string;
  action?: string;
  payload: unknown;
};

type Submit = (id: string, bytes: Uint8Array, options: { timeoutMs: number }) =>
  Promise<{ ok: true } | { ok: false; outcome: string }>;

const handle = "product-price-change";
const reply = (status: number) => new Response(null, { status });
const key = (...parts: string[]) => hash("sha256", JSON.stringify(parts));

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function price(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(value);
}

// Project the template's Events query. Never queue the session or the whole body.
function project(payload: unknown, app: string, shop: string) {
  if (!record(payload) || payload.topic !== "Product" || payload.action !== "update" ||
      payload.handle !== handle || !record(payload.data) || !record(payload.query_variables)) return;
  const { product, productVariant: variant } = payload.data;
  if (!record(product) || !record(variant) || product.status !== "ACTIVE" ||
      typeof product.id !== "string" || !/^gid:\/\/shopify\/Product\/\d+$/.test(product.id) ||
      typeof variant.id !== "string" || !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variant.id) ||
      payload.query_variables.productId !== product.id || payload.query_variables.variantsId !== variant.id ||
      !price(variant.price) || !(variant.compareAtPrice === null || price(variant.compareAtPrice))) return;
  return {
    item: key(app, shop, product.id, variant.id),
    price: variant.price,
    compareAtPrice: variant.compareAtPrice,
  };
}

export function priceAction(
  scope: { app: string; shop: string },
  verify: (request: Request) => Promise<Delivery>,
  submit: Submit,
) {
  const { app, shop } = scope;
  if (!app.trim() || !shop.trim()) throw new Error("Configure the app and shop on the server.");

  return async ({ request }: { request: Request }) => {
    // Leave room in Shopify's five-second budget for sending the response.
    const deadline = performance.now() + 3500;
    let delivery: Delivery;
    try {
      delivery = await verify(request);
    } catch (error) {
      return error instanceof Response && [400, 401, 405].includes(error.status)
        ? reply(error.status) : reply(503);
    }

    if (delivery.shop !== shop || delivery.session?.shop !== shop) return reply(403);
    if (delivery.webhookType !== "events" || delivery.topic !== "PRODUCT" ||
        delivery.handle !== handle || delivery.action !== "update" ||
        typeof delivery.webhookId !== "string" || !delivery.webhookId.trim()) return reply(400);

    const input = project(delivery.payload, app, shop);
    if (!input) return reply(422);

    // Equal prices can come from different deliveries. Only a retry reuses the ID.
    const id = key(app, shop, handle, delivery.webhookId);
    const timeoutMs = Math.floor(deadline - performance.now());
    if (timeoutMs < 1) return reply(503);
    try {
      const saved = await submit(id, Buffer.from(JSON.stringify(input)), { timeoutMs });
      if (saved.ok) return reply(200);
      return reply(saved.outcome === "conflict" ? 409 : 503);
    } catch {
      return reply(503);
    }
  };
}
