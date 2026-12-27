// Internal order model used by the server-side order modules. Types only.
// The customer-facing shapes (OrderLine, PublicOrder) live in
// lib/order-schema.ts.

import type {
  CustomerContact,
  OrderLine,
  PaymentMethod,
  ShippingAddress,
} from "@/lib/order-schema";
import type { OrderTotals } from "@/lib/pricing";
import type { FulfilmentMode } from "@/lib/server/checkout-config";

export type FulfilmentRecord =
  | { status: "pending" }
  | {
      status: "submitted";
      provider: "qikink";
      mode: FulfilmentMode;
      /** The supplier's reference for this order. */
      providerOrderId: string;
      submittedAt: string;
    }
  | {
      status: "failed";
      mode: FulfilmentMode;
      failedAt: string;
      /** Operator-facing detail. Never sent to the browser. */
      error: string;
      /**
       * True when the supplier may have received the order even though we saw
       * a failure (for example a timeout). Such an order is never resubmitted
       * automatically: check the supplier dashboard first.
       */
      outcomeUnknown: boolean;
    };

export type Order = {
  /** Human-friendly order number, e.g. "SFS-7K2M9-QX4PD". */
  id: string;
  createdAt: string;
  /** True for every order until live orders are supported. */
  test: boolean;
  currency: "INR";
  lines: OrderLine[];
  customer: CustomerContact;
  shippingAddress: ShippingAddress & { country: "IN" };
  payment: { method: PaymentMethod; status: "due_on_delivery" };
  totals: OrderTotals;
  fulfilment: FulfilmentRecord;
  /**
   * SHA-256 of the private access token that lets the customer view this
   * order. The token itself is returned to the customer; the only other copy
   * is in the idempotency record (kept for 24 hours), so that a repeated
   * checkout attempt can be given the same token.
   */
  accessTokenHash: string;
};
