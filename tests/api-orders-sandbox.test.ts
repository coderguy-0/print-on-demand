import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/orders/route";
import { ORDER_ID_PATTERN } from "@/lib/order-schema";
import { resetOrderStore } from "@/lib/server/order-store";
import { resetQikinkTokenCache } from "@/lib/server/qikink";
import { resetRateLimits } from "@/lib/server/rate-limit";
import {
  FAKE_QIKINK_CLIENT_ID,
  FAKE_QIKINK_CLIENT_SECRET,
  createFakeQikink,
  jsonResponse,
  type FakeQikink,
} from "./fake-qikink";
import { validOrderRequest } from "./helpers";

// ---------------------------------------------------------------------------
// The whole server-side path in sandbox mode: HTTP request -> validation ->
// pricing -> Qikink adapter -> (fake) Qikink -> HTTP response.
//
// The real SKU mapping ships empty, so these tests substitute a small one.
// As everywhere else, "Qikink" here is the stand-in from tests/fake-qikink.ts.
// ---------------------------------------------------------------------------

vi.mock("@/lib/server/qikink-catalogue", () => ({
  qikinkCatalogue: {
    "sf-heavyweight-tee": {
      source: "my-products",
      skuBySize: { M: "STORE-SKU-TEE-M" },
    },
  },
}));

let qikink: FakeQikink;
let keyCounter = 0;

function postOrder(body: unknown, key?: string): Promise<Response> {
  keyCounter += 1;
  return POST(
    new Request("http://localhost/api/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": key ?? `sandbox-attempt-${String(keyCounter).padStart(6, "0")}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  resetOrderStore();
  resetRateLimits();
  resetQikinkTokenCache();
  qikink = createFakeQikink();
  vi.stubGlobal("fetch", qikink.fetch);
  vi.stubEnv("CHECKOUT_MODE", "test");
  vi.stubEnv("QIKINK_MODE", "sandbox");
  vi.stubEnv("QIKINK_CLIENT_ID", FAKE_QIKINK_CLIENT_ID);
  vi.stubEnv("QIKINK_CLIENT_SECRET", FAKE_QIKINK_CLIENT_SECRET);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/orders in sandbox mode", () => {
  it("sends a server-priced order to Qikink and confirms it", async () => {
    const response = await postOrder({
      ...validOrderRequest({
        items: [{ productId: "sf-heavyweight-tee", size: "M", quantity: 2 }],
      }),
      // A tampered total must not reach the supplier.
      total: 1,
    });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.order.status).toBe("confirmed");
    expect(body.order.test).toBe(true);
    expect(body.order.totals).toEqual({ subtotal: 1798, shipping: 0, total: 1798 });

    expect(qikink.count("/api/token")).toBe(1);
    expect(qikink.count("/api/order/create")).toBe(1);

    const sent = JSON.parse(qikink.calls[1].body);
    expect(sent).toEqual({
      order_number: body.order.id.replaceAll("-", ""),
      qikink_shipping: "1",
      gateway: "COD",
      total_order_value: "1798",
      line_items: [
        {
          search_from_my_products: 1,
          quantity: "2",
          price: "899",
          sku: "STORE-SKU-TEE-M",
        },
      ],
      shipping_address: {
        first_name: "Asha",
        last_name: "Rao",
        address1: "12 Lake View Road",
        address2: "",
        phone: "9876543210",
        email: "asha@example.com",
        city: "Bengaluru",
        zip: "560001",
        province: "Karnataka",
        country_code: "IN",
      },
    });

    // Supplier details and credentials never reach the browser.
    const text = JSON.stringify(body);
    for (const internal of ["7451136", "STORE-SKU", FAKE_QIKINK_CLIENT_SECRET]) {
      expect(text).not.toContain(internal);
    }
  });

  it("submits a repeated attempt to Qikink only once", async () => {
    const key = "sandbox-repeat-attempt-01";
    const first = await postOrder(validOrderRequest(), key);
    const second = await postOrder(validOrderRequest(), key);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
    expect(qikink.count("/api/order/create")).toBe(1);
  });

  it("lets the customer retry after Qikink definitely rejects the order", async () => {
    const key = "sandbox-rejected-attempt-01";
    qikink.failCreateWith(() =>
      jsonResponse(200, { error: "Invalid SKU", status_code: "400" }),
    );

    const rejected = await postOrder(validOrderRequest(), key);
    const rejectedText = await rejected.text();
    expect(rejected.status).toBe(502);
    expect(JSON.parse(rejectedText).error.code).toBe("order_not_placed");
    // Qikink's reason is for the operator's log, not the customer.
    expect(rejectedText).not.toContain("Invalid SKU");
    expect(rejectedText).not.toContain("SFS-");

    qikink.failCreateWith(undefined);
    const retried = await postOrder(validOrderRequest(), key);
    expect(retried.status).toBe(201);

    // Both attempts carried the same order number.
    const createCalls = qikink.calls.filter((call) =>
      call.url.endsWith("/api/order/create"),
    );
    expect(createCalls).toHaveLength(2);
    expect(JSON.parse(createCalls[0].body).order_number).toBe(
      JSON.parse(createCalls[1].body).order_number,
    );
  });

  it("holds the order, and does not resend it, when Qikink's answer is lost", async () => {
    const key = "sandbox-lost-answer-attempt-01";
    qikink.failCreateWith(() => {
      throw new TypeError("fetch failed");
    });

    const first = await postOrder(validOrderRequest(), key);
    const body = await first.json();

    expect(first.status).toBe(502);
    expect(body.error.code).toBe("order_unconfirmed");
    expect(body.error.orderId).toMatch(ORDER_ID_PATTERN);
    expect(qikink.count("/api/order/create")).toBe(1);

    // Qikink is healthy again, but the order must not be sent a second time.
    qikink.failCreateWith(undefined);
    const second = await postOrder(validOrderRequest(), key);

    expect(second.status).toBe(502);
    expect(await second.json()).toEqual(body);
    expect(qikink.count("/api/order/create")).toBe(1);
  });

  it("refuses an order containing an item with no SKU mapping", async () => {
    const response = await postOrder(
      validOrderRequest({
        items: [
          { productId: "sf-heavyweight-tee", size: "M", quantity: 1 },
          { productId: "sf-canvas-tote", size: "One size", quantity: 1 },
        ],
      }),
    );

    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("order_not_placed");
    expect(qikink.calls).toHaveLength(0);
  });
});
