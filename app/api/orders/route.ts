import { validateOrderRequest } from "@/lib/order-schema";
import {
  getCheckoutConfig,
  reportCheckoutConfigProblem,
} from "@/lib/server/checkout-config";
import {
  placeOrder,
  toPublicOrder,
  type PlaceOrderOutcome,
} from "@/lib/server/orders";
import { consumeRateLimit } from "@/lib/server/rate-limit";

// ---------------------------------------------------------------------------
// POST /api/orders — place an order.
//
// Request:  JSON body { items, customer, shippingAddress, paymentMethod }
//           (see lib/order-schema.ts) and an `Idempotency-Key` header that
//           identifies this checkout attempt.
// Response: 201 { order, accessToken } for a new order, or 200 with the same
//           body when a finished attempt is repeated. Errors use
//           { error: { code, message, ... } }.
//
// `accessToken` is the customer's private key to this order: it is needed to
// read the order back (GET /api/orders/:id) and is not shown again.
//
// The body never contains prices: the server prices the order itself.
// ---------------------------------------------------------------------------

const MAX_BODY_BYTES = 16 * 1024;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

const RATE_WINDOW_MS = 60_000;
/** Requests allowed per client address per minute, valid or not. */
const PER_CLIENT_LIMIT = 10;
/**
 * Valid orders accepted per minute across all clients. Kept below the request
 * rate Qikink is reported to allow, so a burst here cannot exhaust it. Only
 * requests that pass validation count, so malformed requests cannot use up
 * the allowance for everyone else.
 */
const GLOBAL_ORDER_LIMIT = 20;

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Response {
  return json(status, { error: { code, message, ...extra } }, headers);
}

/**
 * Best-effort client address; only reliable behind a proxy you control.
 * Requests without one share a single allowance.
 */
function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  const address = first || request.headers.get("x-real-ip")?.trim() || "unknown";
  return address.slice(0, 64);
}

function rateLimited(retryAfterSeconds: number): Response {
  return errorResponse(
    429,
    "rate_limited",
    "Too many attempts. Please wait a moment and try again.",
    {},
    { "Retry-After": String(retryAfterSeconds) },
  );
}

/** Read the request body as text, refusing anything over `maxBytes`. */
async function readBodyText(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const declaredLength = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function POST(request: Request): Promise<Response> {
  const config = getCheckoutConfig();
  if (!config.enabled) {
    reportCheckoutConfigProblem(config);
    return errorResponse(
      503,
      "checkout_disabled",
      "Checkout isn't open yet.",
    );
  }

  const clientLimit = consumeRateLimit(
    `orders:client:${clientAddress(request)}`,
    PER_CLIENT_LIMIT,
    RATE_WINDOW_MS,
  );
  if (!clientLimit.allowed) return rateLimited(clientLimit.retryAfterSeconds);

  // Requiring JSON keeps plain HTML forms on other sites from posting here.
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(contentType)) {
    return errorResponse(
      415,
      "unsupported_media_type",
      "Send the order as application/json.",
    );
  }

  const idempotencyKey = request.headers.get("idempotency-key") ?? "";
  if (!IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    return errorResponse(
      400,
      "invalid_idempotency_key",
      "An Idempotency-Key header (16-128 letters, digits, - or _) is required.",
    );
  }

  const text = await readBodyText(request, MAX_BODY_BYTES);
  if (text === null) {
    return errorResponse(413, "payload_too_large", "The order is too large.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return errorResponse(400, "invalid_json", "The order could not be read.");
  }

  const validation = validateOrderRequest(payload);
  if (!validation.ok) {
    return errorResponse(
      422,
      "validation_failed",
      "Some details need your attention.",
      {
        fieldErrors: validation.fieldErrors,
        itemErrors: validation.itemErrors,
      },
    );
  }

  const orderLimit = consumeRateLimit(
    "orders:all",
    GLOBAL_ORDER_LIMIT,
    RATE_WINDOW_MS,
  );
  if (!orderLimit.allowed) return rateLimited(orderLimit.retryAfterSeconds);

  let outcome: PlaceOrderOutcome;
  try {
    outcome = await placeOrder(validation.value, {
      idempotencyKey,
      fulfilment: config.fulfilment,
    });
  } catch (error) {
    // placeOrder only throws when the order store fails before the supplier
    // has been contacted, so nothing was ordered and trying again is safe.
    console.error(
      `[orders] Unexpected error while placing an order: ${error instanceof Error ? error.message : String(error)}`,
    );
    return errorResponse(
      500,
      "internal_error",
      "Something went wrong on our side. Please try again in a moment.",
    );
  }

  switch (outcome.kind) {
    case "created":
    case "replayed":
      return json(outcome.kind === "created" ? 201 : 200, {
        order: toPublicOrder(outcome.order),
        accessToken: outcome.accessToken,
      });
    case "in_progress":
      return errorResponse(
        409,
        "order_in_progress",
        "Your order is already being placed. Please wait a moment.",
      );
    case "key_reused":
      return errorResponse(
        422,
        "idempotency_key_reused",
        "This checkout attempt has already been used for a different order. Please try again.",
      );
    case "fulfilment_failed":
      // The detailed cause is logged server-side and deliberately not exposed.
      return errorResponse(
        502,
        "order_not_placed",
        "We couldn't place your order just now. Please try again in a moment.",
      );
    case "needs_review":
      // We cannot tell whether the supplier received the order, so the
      // customer is asked not to repeat it and given a reference to quote.
      return errorResponse(
        502,
        "order_unconfirmed",
        "We couldn't confirm your order. Please don't place it again — contact us and quote your order reference.",
        { orderId: outcome.orderId },
      );
  }
}
