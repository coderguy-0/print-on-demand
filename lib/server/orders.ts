import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  ORDER_ID_PATTERN,
  type OrderLine,
  type OrderRequest,
  type PublicOrder,
} from "@/lib/order-schema";
import { computeTotals } from "@/lib/pricing";
import { getProductById } from "@/lib/products";
import type { FulfilmentMode } from "@/lib/server/checkout-config";
import {
  claimIdempotencyKey,
  getOrder,
  saveOrder,
  transitionIdempotencyState,
} from "@/lib/server/order-store";
import type { Order } from "@/lib/server/order-types";
import {
  FulfilmentError,
  submitOrderToFulfilment,
  type FulfilmentResult,
  type SubmitOrder,
} from "@/lib/server/qikink";

// ---------------------------------------------------------------------------
// Order service: prices an order from the catalogue, records it, submits it
// for fulfilment and guards against duplicates.
// ---------------------------------------------------------------------------

// Crockford base32: no I, L, O or U, so order numbers are easy to read aloud
// and hard to mistype. Keep in step with ORDER_ID_PATTERN in order-schema.ts.
const ORDER_ID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function randomCode(length: number): string {
  let code = "";
  // 256 is a multiple of 32, so `byte % 32` is uniformly distributed.
  for (const byte of randomBytes(length)) {
    code += ORDER_ID_ALPHABET[byte % ORDER_ID_ALPHABET.length];
  }
  return code;
}

/**
 * Order numbers are random (not sequential) so they reveal nothing about
 * order volume, and are kept to 13 alphanumeric characters plus separators so
 * they fit Qikink's 15-character order_number limit.
 */
export function generateOrderId(): string {
  return `SFS-${randomCode(5)}-${randomCode(5)}`;
}

function hashAccessToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

/** Stable hash of an order request, used to detect idempotency-key reuse. */
function fingerprintRequest(request: OrderRequest): string {
  const canonical = {
    items: [...request.items]
      .sort(
        (a, b) =>
          a.productId.localeCompare(b.productId) ||
          a.size.localeCompare(b.size),
      )
      .map(({ productId, size, quantity }) => [productId, size, quantity]),
    customer: [
      request.customer.name,
      request.customer.email,
      request.customer.phone,
    ],
    shippingAddress: [
      request.shippingAddress.line1,
      request.shippingAddress.line2,
      request.shippingAddress.city,
      request.shippingAddress.state,
      request.shippingAddress.pincode,
    ],
    paymentMethod: request.paymentMethod,
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/**
 * Build a new order from a validated request. Prices come from the catalogue
 * here on the server; the request carries no prices at all.
 */
function buildOrder(request: OrderRequest): { order: Order; accessToken: string } {
  const lines: OrderLine[] = request.items.map((item) => {
    const product = getProductById(item.productId);
    if (!product) {
      // Unreachable after validation; fail loudly rather than misprice.
      throw new Error(`Unknown product in validated order: ${item.productId}`);
    }
    return {
      productId: product.id,
      name: product.name,
      size: item.size,
      quantity: item.quantity,
      unitPrice: product.price,
      lineTotal: product.price * item.quantity,
    };
  });

  const accessToken = randomBytes(24).toString("base64url");

  const order: Order = {
    id: generateOrderId(),
    createdAt: new Date().toISOString(),
    // Live orders are not supported yet, so every order is a test order.
    test: true,
    currency: "INR",
    lines,
    customer: request.customer,
    shippingAddress: { ...request.shippingAddress, country: "IN" },
    payment: { method: request.paymentMethod, status: "due_on_delivery" },
    totals: computeTotals(lines),
    fulfilment: { status: "pending" },
    accessTokenHash: hashAccessToken(accessToken).toString("hex"),
  };

  return { order, accessToken };
}

/** A new order whose random order number is not already in use. */
async function buildUnusedOrder(
  request: OrderRequest,
): Promise<{ order: Order; accessToken: string }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const draft = buildOrder(request);
    if (!(await getOrder(draft.order.id))) return draft;
  }
  throw new Error("Could not generate an unused order number.");
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type PlaceOrderOptions = {
  /** Client-generated key identifying this checkout attempt. */
  idempotencyKey: string;
  fulfilment: FulfilmentMode;
  /** Override the fulfilment call (used by tests). */
  submit?: SubmitOrder;
};

export type PlaceOrderOutcome =
  /** A new order was placed. */
  | { kind: "created"; order: Order; accessToken: string }
  /** This attempt had already succeeded; the original order is returned. */
  | { kind: "replayed"; order: Order; accessToken: string }
  /** The same attempt is still being processed by another request. */
  | { kind: "in_progress" }
  /** The idempotency key was already used for a different order request. */
  | { kind: "key_reused" }
  /** The supplier definitely did not take the order. Safe to retry (same key). */
  | { kind: "fulfilment_failed"; orderId: string }
  /**
   * We could not tell whether the supplier took the order (for example the
   * request timed out). It is NOT resubmitted automatically, because that
   * could make and ship it twice; a person has to check it.
   */
  | { kind: "needs_review"; orderId: string };

/**
 * Place an order.
 *
 * Duplicate protection: each checkout attempt carries an idempotency key, and
 * an order is submitted to the supplier at most once unless the supplier
 * definitely rejected it:
 *   - a finished attempt is replayed, not repeated;
 *   - an attempt the supplier definitely rejected is retried as the SAME
 *     order (same order number);
 *   - an attempt whose outcome is unknown is held for manual review.
 *
 *
 * The same caution applies to our own record-keeping: if the order store
 * fails once the supplier has been contacted, the order is held for review
 * rather than reported as failed, and the attempt is left "in progress" so it
 * can never be retried automatically.
 *
 * Note for the database-backed store: an attempt left "in progress" by a
 * crash has an unknown outcome too, and must be reviewed rather than retried.
 *
 * Throws only if the order store fails before the supplier is contacted, in
 * which case nothing has been ordered.
 */
export async function placeOrder(
  request: OrderRequest,
  options: PlaceOrderOptions,
): Promise<PlaceOrderOutcome> {
  const { idempotencyKey, fulfilment } = options;
  const submit = options.submit ?? submitOrderToFulfilment;
  const fingerprint = fingerprintRequest(request);
  const draft = await buildUnusedOrder(request);

  const claim = await claimIdempotencyKey({
    key: idempotencyKey,
    fingerprint,
    orderId: draft.order.id,
    accessToken: draft.accessToken,
    state: "in_progress",
    createdAt: Date.now(),
  });

  let order: Order;
  let accessToken: string;

  if (claim.claimed) {
    order = draft.order;
    accessToken = draft.accessToken;
    await saveOrder(order);
  } else {
    const { existing } = claim;
    if (existing.fingerprint !== fingerprint) return { kind: "key_reused" };
    if (existing.state === "in_progress") return { kind: "in_progress" };

    const stored = await getOrder(existing.orderId);
    if (!stored) {
      // This attempt was made before but its order record is missing, so we
      // cannot tell how far it got. Do not invite a second order.
      console.error(
        `[orders] No order record for ${existing.orderId}, although a checkout attempt refers to it. Held for review.`,
      );
      return { kind: "needs_review", orderId: existing.orderId };
    }

    if (existing.state === "completed") {
      return { kind: "replayed", order: stored, accessToken: existing.accessToken };
    }

    if (stored.fulfilment.status === "failed" && stored.fulfilment.outcomeUnknown) {
      // The supplier may already have this order. Sending it again could
      // make and ship it twice, so it waits for a person to check.
      return { kind: "needs_review", orderId: stored.id };
    }

    // The supplier definitely rejected the earlier attempt: retry it as the
    // same order. The conditional transition lets only one retry proceed.
    const resumed = await transitionIdempotencyState(
      idempotencyKey,
      "failed",
      "in_progress",
    );
    if (!resumed) return { kind: "in_progress" };

    order = stored;
    accessToken = existing.accessToken;
  }

  let result: FulfilmentResult;
  try {
    result = await submit(order, fulfilment);
  } catch (error) {
    const message = describeError(error);
    // A failure we do not recognise is treated as "outcome unknown".
    const outcomeUnknown =
      error instanceof FulfilmentError ? error.outcomeUnknown : true;

    // Operator log: the order number and the cause. This module adds no
    // customer details to it.
    console.error(
      `[orders] Fulfilment failed for ${order.id} (${fulfilment}): ${message}` +
        (outcomeUnknown
          ? " — OUTCOME UNKNOWN: the supplier may have received this order. It will not be resubmitted automatically; check the supplier dashboard for this order number."
          : ""),
    );

    try {
      await saveOrder({
        ...order,
        fulfilment: {
          status: "failed",
          mode: fulfilment,
          failedAt: new Date().toISOString(),
          error: message,
          outcomeUnknown,
        },
      });
      await transitionIdempotencyState(idempotencyKey, "in_progress", "failed");
    } catch (storeError) {
      // The failure could not be recorded. The attempt stays "in progress",
      // which blocks every automatic retry, so hold it for review.
      console.error(
        `[orders] The failed attempt for ${order.id} could not be recorded (${describeError(storeError)}). Held for review.`,
      );
      return { kind: "needs_review", orderId: order.id };
    }

    return outcomeUnknown
      ? { kind: "needs_review", orderId: order.id }
      : { kind: "fulfilment_failed", orderId: order.id };
  }

  // From here on the supplier has the order.
  order = {
    ...order,
    fulfilment: {
      status: "submitted",
      provider: result.provider,
      mode: result.mode,
      providerOrderId: result.providerOrderId,
      submittedAt: new Date().toISOString(),
    },
  };

  try {
    await saveOrder(order);
    await transitionIdempotencyState(idempotencyKey, "in_progress", "completed");
  } catch (storeError) {
    // The order exists at the supplier but not (reliably) in our records.
    // Reporting a failure would invite a second order, so hold it for review
    // and log the supplier's reference so it can be reconciled by hand.
    console.error(
      `[orders] ${order.id} WAS ACCEPTED by the supplier (${fulfilment}, reference ${result.providerOrderId}) but could not be recorded (${describeError(storeError)}). It will not be resubmitted; reconcile it by hand.`,
    );
    return { kind: "needs_review", orderId: order.id };
  }

  return { kind: "created", order, accessToken };
}

/**
 * Look an order up on behalf of a customer. Returns the order only when the
 * access token matches; an unknown order and a wrong token are
 * indistinguishable to the caller.
 */
export async function getOrderForViewer(
  id: string,
  accessToken: string | null | undefined,
): Promise<Order | undefined> {
  if (!accessToken || !ORDER_ID_PATTERN.test(id)) return undefined;

  const order = await getOrder(id);
  if (!order) return undefined;

  const expected = Buffer.from(order.accessTokenHash, "hex");
  const actual = hashAccessToken(accessToken);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return undefined;
  }
  return order;
}

/** Strip internal fields so an order can be shown to its customer. */
export function toPublicOrder(order: Order): PublicOrder {
  const status =
    order.fulfilment.status === "submitted"
      ? "confirmed"
      : order.fulfilment.status === "failed"
        ? "failed"
        : "processing";

  return {
    id: order.id,
    createdAt: order.createdAt,
    test: order.test,
    status,
    currency: order.currency,
    lines: order.lines,
    customer: order.customer,
    shippingAddress: order.shippingAddress,
    payment: order.payment,
    totals: order.totals,
  };
}
