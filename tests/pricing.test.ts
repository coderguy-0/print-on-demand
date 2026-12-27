import { describe, expect, it } from "vitest";
import {
  FLAT_SHIPPING_FEE,
  FREE_SHIPPING_THRESHOLD,
  computeShipping,
  computeTotals,
} from "@/lib/pricing";

describe("computeShipping", () => {
  it("charges nothing for an empty order", () => {
    expect(computeShipping(0)).toBe(0);
  });

  it("charges the flat fee below the free-delivery threshold", () => {
    expect(computeShipping(1)).toBe(FLAT_SHIPPING_FEE);
    expect(computeShipping(FREE_SHIPPING_THRESHOLD - 1)).toBe(FLAT_SHIPPING_FEE);
  });

  it("is free at and above the threshold", () => {
    expect(computeShipping(FREE_SHIPPING_THRESHOLD)).toBe(0);
    expect(computeShipping(FREE_SHIPPING_THRESHOLD + 1)).toBe(0);
  });
});

describe("computeTotals", () => {
  it("sums lines and adds delivery", () => {
    expect(
      computeTotals([
        { unitPrice: 899, quantity: 1 },
        { unitPrice: 100, quantity: 2 },
      ]),
    ).toEqual({
      subtotal: 1099,
      shipping: FLAT_SHIPPING_FEE,
      total: 1099 + FLAT_SHIPPING_FEE,
    });
  });

  it("waives delivery once the subtotal reaches the threshold", () => {
    expect(computeTotals([{ unitPrice: 899, quantity: 2 }])).toEqual({
      subtotal: 1798,
      shipping: 0,
      total: 1798,
    });
  });

  it("returns zeroes for no lines", () => {
    expect(computeTotals([])).toEqual({ subtotal: 0, shipping: 0, total: 0 });
  });
});
