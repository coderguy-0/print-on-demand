// ---------------------------------------------------------------------------
// Pricing rules shared by the storefront UI and the order API.
//
// SAMPLE COMMERCIAL POLICY: the delivery fee and free-delivery threshold below
// are placeholders for development, like the sample catalogue. Finalise the
// real shipping policy (README milestone 1) before launch. Catalogue prices
// are treated as tax-inclusive whole rupees.
//
// The server always recomputes totals from the catalogue with these functions;
// amounts sent by the browser are never trusted.
// ---------------------------------------------------------------------------

/** Flat delivery charge (INR) for orders below the free-delivery threshold. */
export const FLAT_SHIPPING_FEE = 79;

/** Orders with a subtotal at or above this amount (INR) are delivered free. */
export const FREE_SHIPPING_THRESHOLD = 1499;

/** Maximum units of one product variant (product + size) in a single order. */
export const MAX_QUANTITY_PER_LINE = 10;

/** Maximum number of distinct product variants in a single order. */
export const MAX_ORDER_LINES = 20;

export type OrderTotals = {
  subtotal: number;
  shipping: number;
  total: number;
};

export function computeShipping(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : FLAT_SHIPPING_FEE;
}

export function computeTotals(
  lines: ReadonlyArray<{ unitPrice: number; quantity: number }>,
): OrderTotals {
  const subtotal = lines.reduce(
    (sum, line) => sum + line.unitPrice * line.quantity,
    0,
  );
  const shipping = computeShipping(subtotal);
  return { subtotal, shipping, total: subtotal + shipping };
}
