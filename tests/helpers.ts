import type { OrderRequest } from "@/lib/order-schema";

/** A valid order request; pass overrides to vary one part of it. */
export function validOrderRequest(
  overrides: Partial<OrderRequest> = {},
): OrderRequest {
  return {
    items: [{ productId: "sf-heavyweight-tee", size: "M", quantity: 1 }],
    customer: {
      name: "Asha Rao",
      email: "asha@example.com",
      phone: "9876543210",
    },
    shippingAddress: {
      line1: "12 Lake View Road",
      line2: "",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
    },
    paymentMethod: "cod",
    ...overrides,
  };
}
