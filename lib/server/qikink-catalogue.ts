import "server-only";

// ---------------------------------------------------------------------------
// Storefront product -> Qikink SKU mapping.
//
// Server-only on purpose: supplier SKUs and print-ready artwork URLs must not
// be shipped to the browser, so they do not live in lib/products.ts.
//
// THIS MAP IS EMPTY because the storefront catalogue is still sample content
// with no real Qikink products behind it. Mock fulfilment does not need it.
// Sandbox fulfilment refuses to submit an order until every item in that
// order is mapped here, which keeps made-up SKUs from ever reaching Qikink.
//
// Fill it in once the catalogue is finalised (README milestone 1). Take every
// SKU, print type id and placement code from your own Qikink dashboard — do
// not guess them.
//
// Two ways Qikink can resolve a line item:
//
//   source: "my-products"
//     The SKU belongs to a product you created under "My Products" in the
//     Qikink dashboard, with the design already attached. Qikink only needs
//     the SKU. Reported NOT to work in Qikink's sandbox (it has no My Products
//     data), so this mode can only be exercised against the live API.
//
//   source: "catalogue"
//     The SKU is a blank garment from Qikink's catalogue and the design is
//     sent with each order. This is the mode reported to work in the sandbox.
//
// Example (illustrative values only):
//
//   "sf-heavyweight-tee": {
//     source: "catalogue",
//     skuBySize: { S: "<qikink sku>", M: "<qikink sku>", L: "<qikink sku>" },
//     printTypeId: 1,
//     designs: [
//       {
//         designCode: "sf-tee-front-01",
//         placementSku: "fr",
//         designUrl: "https://your-cdn.example/artwork/tee-front.png",
//         mockupUrl: "https://your-cdn.example/mockups/tee-front.jpg",
//         widthInches: 10,
//         heightInches: 12,
//       },
//     ],
//   },
// ---------------------------------------------------------------------------

export type QikinkDesign = {
  /** Your own reference code for this artwork. */
  designCode: string;
  /** Print placement code from Qikink, e.g. "fr" (front) or "bk" (back). */
  placementSku: string;
  /** Publicly reachable URL of the print-ready artwork. */
  designUrl: string;
  /** Publicly reachable URL of the product mockup. */
  mockupUrl: string;
  widthInches?: number;
  heightInches?: number;
};

export type QikinkProductMapping =
  | {
      source: "my-products";
      /** Storefront size -> Qikink SKU. */
      skuBySize: Record<string, string>;
    }
  | {
      source: "catalogue";
      /** Storefront size -> Qikink SKU. */
      skuBySize: Record<string, string>;
      /** Qikink print type id for this product (from the Qikink dashboard). */
      printTypeId: number;
      designs: QikinkDesign[];
    };

/** Keyed by storefront product id (see lib/products.ts). */
export type QikinkCatalogue = Record<string, QikinkProductMapping>;

export const qikinkCatalogue: QikinkCatalogue = {};
