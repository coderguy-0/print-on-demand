import "server-only";

import type { FulfilmentMode } from "@/lib/server/checkout-config";
import type { Order } from "@/lib/server/order-types";
import {
  qikinkCatalogue,
  type QikinkCatalogue,
} from "@/lib/server/qikink-catalogue";

// ---------------------------------------------------------------------------
// Qikink fulfilment adapter (server-only).
//
//   mock     No network. Pretends Qikink accepted the order, so the storefront
//            order flow can be developed and tested without an account.
//   sandbox  Sends the order to Qikink's sandbox API.
//
// There is deliberately no live mode yet; see lib/server/checkout-config.ts.
// When it is added, the live API base is https://api.qikink.com and uses a
// different client secret from the sandbox.
//
// STATUS OF THE SANDBOX INTEGRATION — READ BEFORE RELYING ON IT
// The request/response contract below was assembled from publicly available
// integration write-ups and open-source Qikink integrations, NOT confirmed
// with Qikink, and it has NOT been run against Qikink (that needs your
// account's sandbox credentials). It is covered by tests against a stand-in
// that mimics the documented behaviour, which proves this code does what the
// notes describe — not that the notes are right. Treat the first sandbox
// order as the real verification, and see the README checklist.
//
// The contract as understood:
//   POST {base}/api/token            form-encoded: ClientId, client_secret
//        -> { ClientId, Accesstoken, expires_in }
//   POST {base}/api/order/create     headers: ClientId, Accesstoken; JSON body
//        -> { message, order_id, status_code }   (errors can arrive with an
//           error status only in the body's status_code)
// Details reported by people who have integrated it:
//   - order_number must be alphanumeric and at most 15 characters;
//   - quantity, price and total_order_value are sent as strings;
//   - "optional" address keys (last_name, address2) must still be present,
//     as empty strings;
//   - the API is rate limited (reported as 30 requests per minute).
//
// Credentials come from QIKINK_CLIENT_ID / QIKINK_CLIENT_SECRET. Never expose
// them through NEXT_PUBLIC_* variables. Errors raised here never contain
// credentials, access tokens or request bodies; at most they quote a short
// excerpt of Qikink's own error text.
// ---------------------------------------------------------------------------

const QIKINK_SANDBOX_BASE_URL = "https://sandbox.qikink.com";

const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_TOKEN_LIFETIME_SECONDS = 3600;
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
const ORDER_NUMBER_MAX_LENGTH = 15;

type Env = Record<string, string | undefined>;
type FetchLike = typeof fetch;

/** A fulfilment submission that did not succeed. */
export class FulfilmentError extends Error {
  /**
   * True when the supplier may have received the order even though the call
   * failed from our side (timeout, dropped connection, server error).
   */
  readonly outcomeUnknown: boolean;

  constructor(
    message: string,
    options: { outcomeUnknown?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "FulfilmentError";
    this.outcomeUnknown = options.outcomeUnknown ?? false;
  }
}

// --- Payload ---------------------------------------------------------------

export type QikinkDesignPayload = {
  design_code: string;
  width_inches: string;
  height_inches: string;
  placement_sku: string;
  design_link: string;
  mockup_link: string;
};

export type QikinkLineItemPayload = {
  search_from_my_products: 0 | 1;
  quantity: string;
  price: string;
  sku: string;
  print_type_id?: number;
  designs?: QikinkDesignPayload[];
};

export type QikinkOrderPayload = {
  order_number: string;
  /** "1": Qikink ships the order to the customer. */
  qikink_shipping: "1";
  gateway: "COD" | "Prepaid";
  total_order_value: string;
  line_items: QikinkLineItemPayload[];
  shipping_address: {
    first_name: string;
    last_name: string;
    address1: string;
    address2: string;
    phone: string;
    email: string;
    city: string;
    zip: string;
    province: string;
    country_code: "IN";
  };
};

/**
 * Qikink order numbers must be alphanumeric and at most 15 characters, so the
 * storefront order number is sent without its separators
 * ("SFS-7K2M9-QX4PD" -> "SFS7K2M9QX4PD").
 */
export function toQikinkOrderNumber(orderId: string): string {
  const orderNumber = orderId.replace(/[^A-Za-z0-9]/g, "");
  if (orderNumber.length === 0 || orderNumber.length > ORDER_NUMBER_MAX_LENGTH) {
    throw new FulfilmentError(
      `Order number "${orderId}" cannot be expressed as a Qikink order number (1-${ORDER_NUMBER_MAX_LENGTH} alphanumeric characters).`,
    );
  }
  return orderNumber;
}

function splitName(fullName: string): { first: string; last: string } {
  const [first = "", ...rest] = fullName.trim().split(/\s+/);
  return { first, last: rest.join(" ") };
}

/**
 * Map a storefront order onto Qikink's create-order payload. Throws if any
 * item has no SKU mapping, so an unmapped order is never sent.
 */
export function buildQikinkOrderPayload(
  order: Order,
  catalogue: QikinkCatalogue = qikinkCatalogue,
): QikinkOrderPayload {
  const unmapped: string[] = [];
  const lineItems: QikinkLineItemPayload[] = [];

  for (const line of order.lines) {
    const mapping = catalogue[line.productId];
    const sku = mapping?.skuBySize[line.size];
    if (!mapping || !sku) {
      unmapped.push(`${line.productId} (size ${line.size})`);
      continue;
    }

    const base = {
      quantity: String(line.quantity),
      price: String(line.unitPrice),
      sku,
    };

    if (mapping.source === "my-products") {
      lineItems.push({ search_from_my_products: 1, ...base });
    } else {
      lineItems.push({
        search_from_my_products: 0,
        ...base,
        print_type_id: mapping.printTypeId,
        designs: mapping.designs.map((design) => ({
          design_code: design.designCode,
          width_inches:
            design.widthInches === undefined ? "" : String(design.widthInches),
          height_inches:
            design.heightInches === undefined
              ? ""
              : String(design.heightInches),
          placement_sku: design.placementSku,
          design_link: design.designUrl,
          mockup_link: design.mockupUrl,
        })),
      });
    }
  }

  if (unmapped.length > 0) {
    throw new FulfilmentError(
      `No Qikink SKU is mapped for: ${unmapped.join(", ")}. Add the mapping in lib/server/qikink-catalogue.ts.`,
    );
  }

  const { first, last } = splitName(order.customer.name);

  return {
    order_number: toQikinkOrderNumber(order.id),
    qikink_shipping: "1",
    // Cash on delivery: the courier collects total_order_value from the
    // customer. Confirm the COD workflow and charges with Qikink.
    gateway: "COD",
    total_order_value: String(order.totals.total),
    line_items: lineItems,
    shipping_address: {
      first_name: first,
      last_name: last,
      address1: order.shippingAddress.line1,
      address2: order.shippingAddress.line2,
      phone: order.customer.phone,
      email: order.customer.email,
      city: order.shippingAddress.city,
      zip: order.shippingAddress.pincode,
      province: order.shippingAddress.state,
      country_code: order.shippingAddress.country,
    },
  };
}

// --- HTTP client -----------------------------------------------------------

export type QikinkClientOptions = {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: FetchLike;
};

type JsonResult = { status: number; ok: boolean; body: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A short excerpt of the error text in a response from Qikink, for the
 * operator's logs. It is text from another system, so it is cut to a fixed
 * length and stripped of control characters (it must not be able to forge or
 * break log lines).
 */
function describeResponse(body: unknown): string {
  if (!isRecord(body)) return "";
  const detail = [body.error, body.message].find(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  if (!detail) return "";
  const excerpt = detail
    .slice(0, 300)
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .trim();
  return excerpt ? `: ${excerpt}` : "";
}

async function requestJson(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  description: string,
  outcomeUnknownOnFailure: boolean,
): Promise<JsonResult> {
  let response: Response;
  let text: string;
  try {
    response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    text = await response.text();
  } catch (cause) {
    throw new FulfilmentError(
      `${description} did not complete (network error or timeout).`,
      { outcomeUnknown: outcomeUnknownOnFailure, cause },
    );
  }

  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: response.status, ok: response.ok, body };
}

type CachedToken = { token: string; expiresAt: number };
const tokenCache = new Map<string, CachedToken>();

async function getAccessToken(
  options: QikinkClientOptions,
  forceRefresh = false,
): Promise<string> {
  const cacheKey = `${options.baseUrl}|${options.clientId}`;
  const cached = tokenCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.token;
  }

  const result = await requestJson(
    options.fetch ?? fetch,
    `${options.baseUrl}/api/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        ClientId: options.clientId,
        client_secret: options.clientSecret,
      }).toString(),
    },
    "Qikink token request",
    false,
  );

  const body = isRecord(result.body) ? result.body : {};
  const token = typeof body.Accesstoken === "string" ? body.Accesstoken : "";
  if (!result.ok || !token) {
    tokenCache.delete(cacheKey);
    throw new FulfilmentError(
      `Qikink did not issue an access token (HTTP ${result.status}${describeResponse(result.body)}). Check QIKINK_CLIENT_ID and QIKINK_CLIENT_SECRET.`,
    );
  }

  const expiresIn = Number(body.expires_in);
  const lifetimeSeconds =
    Number.isFinite(expiresIn) && expiresIn > 0
      ? expiresIn
      : DEFAULT_TOKEN_LIFETIME_SECONDS;
  tokenCache.set(cacheKey, {
    token,
    expiresAt: Date.now() + lifetimeSeconds * 1000 - TOKEN_EXPIRY_MARGIN_MS,
  });
  return token;
}

/** Create an order at Qikink and return Qikink's order id. */
export async function createQikinkOrder(
  payload: QikinkOrderPayload,
  options: QikinkClientOptions,
): Promise<{ providerOrderId: string }> {
  const send = (token: string) =>
    requestJson(
      options.fetch ?? fetch,
      `${options.baseUrl}/api/order/create`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ClientId: options.clientId,
          Accesstoken: token,
        },
        body: JSON.stringify(payload),
      },
      "Qikink create-order request",
      // If this call fails midway we cannot tell whether Qikink created the
      // order.
      true,
    );

  let result = await send(await getAccessToken(options));
  if (result.status === 401 || result.status === 403) {
    // The token was rejected, so nothing was created: refresh once and retry.
    result = await send(await getAccessToken(options, true));
  }

  const body = isRecord(result.body) ? result.body : {};
  const bodyStatus = Number(body.status_code);
  const rejectedInBody = Number.isFinite(bodyStatus) && bodyStatus >= 400;
  const orderId = body.order_id;
  const hasOrderId =
    (typeof orderId === "number" && Number.isFinite(orderId)) ||
    (typeof orderId === "string" && orderId.length > 0);

  if (!result.ok || rejectedInBody || !hasOrderId) {
    // A 4xx (or an error status in the body) is a definite rejection. A 5xx,
    // or a "success" without an order id, leaves the outcome uncertain.
    const definitelyRejected =
      rejectedInBody || (result.status >= 400 && result.status < 500);
    throw new FulfilmentError(
      `Qikink did not confirm the order (HTTP ${result.status}${describeResponse(result.body)}).`,
      { outcomeUnknown: !definitelyRejected },
    );
  }

  return { providerOrderId: String(orderId) };
}

// --- Entry point -----------------------------------------------------------

export type FulfilmentResult = {
  provider: "qikink";
  mode: FulfilmentMode;
  providerOrderId: string;
};

export type FulfilmentDependencies = {
  env?: Env;
  fetch?: FetchLike;
  catalogue?: QikinkCatalogue;
};

export type SubmitOrder = (
  order: Order,
  mode: FulfilmentMode,
) => Promise<FulfilmentResult>;

/**
 * Submit an order for fulfilment. Resolves with the supplier's reference, or
 * throws a FulfilmentError.
 */
export async function submitOrderToFulfilment(
  order: Order,
  mode: FulfilmentMode,
  dependencies: FulfilmentDependencies = {},
): Promise<FulfilmentResult> {
  if (!order.test) {
    // Defence in depth: nothing in this build should be able to produce a
    // live order, and none may be sent to a supplier.
    throw new FulfilmentError(
      "Refusing to submit a non-test order: live fulfilment is not supported yet.",
    );
  }

  if (mode === "mock") {
    return {
      provider: "qikink",
      mode,
      providerOrderId: `MOCK-${toQikinkOrderNumber(order.id)}`,
    };
  }

  const env = dependencies.env ?? process.env;
  const clientId = (env.QIKINK_CLIENT_ID ?? "").trim();
  const clientSecret = (env.QIKINK_CLIENT_SECRET ?? "").trim();
  if (!clientId || !clientSecret) {
    throw new FulfilmentError(
      "Qikink sandbox credentials are not configured (QIKINK_CLIENT_ID / QIKINK_CLIENT_SECRET).",
    );
  }

  const payload = buildQikinkOrderPayload(order, dependencies.catalogue);
  const { providerOrderId } = await createQikinkOrder(payload, {
    baseUrl: QIKINK_SANDBOX_BASE_URL,
    clientId,
    clientSecret,
    fetch: dependencies.fetch,
  });

  return { provider: "qikink", mode, providerOrderId };
}

/** Test helper: forget cached access tokens. */
export function resetQikinkTokenCache(): void {
  tokenCache.clear();
}
