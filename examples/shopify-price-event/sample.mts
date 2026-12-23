// Synthetic output of a successful verification. Only the local demo and tests use this.
export const scope = { app: "demo-app", shop: "sample-shop.myshopify.com" };
const productId = "gid://shopify/Product/123";
const variantsId = "gid://shopify/ProductVariant/456";

export function delivery() {
  return {
    shop: scope.shop,
    session: { shop: scope.shop },
    webhookType: "events",
    webhookId: "delivery-1",
    triggeredAt: "2026-10-15T12:00:00Z",
    topic: "PRODUCT",
    action: "update",
    handle: "product-price-change",
    payload: {
      topic: "Product",
      action: "update",
      handle: "product-price-change",
      query_variables: { productId, variantsId },
      data: {
        product: { id: productId, status: "ACTIVE" },
        productVariant: { id: variantsId, price: "80.00", compareAtPrice: "100.00" },
      },
    },
  };
}
