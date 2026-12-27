import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/orders/[id]/route";
import { POST } from "@/app/api/orders/route";
import { ORDER_ID_PATTERN } from "@/lib/order-schema";
import * as orderStore from "@/lib/server/order-store";
import { resetOrderStore } from "@/lib/server/order-store";
import { resetQikinkTokenCache } from "@/lib/server/qikink";
import { resetRateLimits } from "@/lib/server/rate-limit";
import { validOrderRequest } from "./helpers";

const ORDERS_URL = "http://localhost/api/orders";

let keyCounter = 0;
function freshKey(): string {
  keyCounter += 1;
  return `test-attempt-${String(keyCounter).padStart(6, "0")}`;
}

type PostOptions = {
  key?: string | null;
  headers?: Record<string, string>;
  rawBody?: string;
};

function postOrder(body: unknown, options: PostOptions = {}): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (options.key !== null) {
    headers["Idempotency-Key"] = options.key ?? freshKey();
  }
  return POST(
    new Request(ORDERS_URL, {
      method: "POST",
      headers,
      body: options.rawBody ?? JSON.stringify(body),
    }),
  );
}

function getOrder(
  id: string,
  options: { bearer?: string; queryToken?: string } = {},
): Promise<Response> {
  const url = new URL(`${ORDERS_URL}/${id}`);
  if (options.queryToken) url.searchParams.set("token", options.queryToken);
  return GET(
    new Request(url, {
      headers: options.bearer
        ? { Authorization: `Bearer ${options.bearer}` }
        : {},
    }),
    { params: Promise.resolve({ id }) },
  );
}

/** Each request comes from its own address unless a test says otherwise. */
function fromAddress(address: string) {
  return { headers: { "X-Forwarded-For": address } };
}

async function placeValidOrder() {
  const response = await postOrder(validOrderRequest());
  expect(response.status).toBe(201);
  const body = await response.json();
  return body as { order: { id: string }; accessToken: string };
}

beforeEach(() => {
  resetOrderStore();
  resetRateLimits();
  resetQikinkTokenCache();
  vi.stubEnv("CHECKOUT_MODE", "test");
  vi.stubEnv("QIKINK_MODE", "mock");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/orders — availability", () => {
  it.each([
    ["nothing is configured", {}],
    ["checkout is disabled", { CHECKOUT_MODE: "disabled" }],
    ["live mode is requested", { CHECKOUT_MODE: "live" }],
    ["live fulfilment is requested", { CHECKOUT_MODE: "test", QIKINK_MODE: "live" }],
    ["the mode is unrecognised", { CHECKOUT_MODE: "yes" }],
    ["sandbox has no credentials", { CHECKOUT_MODE: "test", QIKINK_MODE: "sandbox" }],
  ])("refuses orders when %s", async (_label, env) => {
    vi.unstubAllEnvs();
    vi.stubEnv("CHECKOUT_MODE", "");
    vi.stubEnv("QIKINK_MODE", "");
    vi.stubEnv("QIKINK_CLIENT_ID", "");
    vi.stubEnv("QIKINK_CLIENT_SECRET", "");
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);

    const response = await postOrder(validOrderRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: { code: "checkout_disabled", message: "Checkout isn't open yet." },
    });
  });
});

describe("POST /api/orders — placing an order", () => {
  it("creates a test order priced by the server", async () => {
    const response = await postOrder(validOrderRequest());
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.order.id).toMatch(ORDER_ID_PATTERN);
    expect(body.order).toMatchObject({
      test: true,
      status: "confirmed",
      currency: "INR",
      totals: { subtotal: 899, shipping: 79, total: 978 },
      payment: { method: "cod", status: "due_on_delivery" },
      customer: validOrderRequest().customer,
    });
    expect(body.accessToken).toMatch(/^[A-Za-z0-9_-]{32}$/);

    // Nothing internal leaks into the response.
    const text = JSON.stringify(body);
    expect(text).not.toContain("accessTokenHash");
    expect(text).not.toContain("fulfilment");
    expect(text).not.toContain("MOCK-");
  });

  it("ignores prices and flags supplied by the client", async () => {
    const response = await postOrder({
      ...validOrderRequest(),
      items: [
        {
          productId: "sf-everyday-hoodie",
          size: "M",
          quantity: 1,
          price: 1,
          unitPrice: 1,
          lineTotal: 1,
        },
      ],
      totals: { subtotal: 1, shipping: 0, total: 1 },
      total: 1,
      test: false,
      status: "confirmed",
    });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.order.totals).toEqual({ subtotal: 1799, shipping: 0, total: 1799 });
    expect(body.order.lines[0]).toMatchObject({ unitPrice: 1799, lineTotal: 1799 });
    expect(body.order.test).toBe(true);
  });

  it("returns the same order when the same attempt is sent twice", async () => {
    const key = freshKey();
    const first = await postOrder(validOrderRequest(), { key });
    const second = await postOrder(validOrderRequest(), { key });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
  });

  it("rejects a key reused for a different order", async () => {
    const key = freshKey();
    await postOrder(validOrderRequest(), { key });
    const response = await postOrder(
      validOrderRequest({
        items: [{ productId: "sf-canvas-tote", size: "One size", quantity: 1 }],
      }),
      { key },
    );

    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("idempotency_key_reused");
  });
});

describe("POST /api/orders — unexpected failures", () => {
  it("answers in the usual error format without leaking the cause", async () => {
    vi.spyOn(orderStore, "claimIdempotencyKey").mockRejectedValueOnce(
      new Error("connect ECONNREFUSED 10.0.0.5:5432"),
    );

    const response = await postOrder(validOrderRequest());
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(JSON.parse(text)).toEqual({
      error: {
        code: "internal_error",
        message: "Something went wrong on our side. Please try again in a moment.",
      },
    });
    expect(text).not.toContain("ECONNREFUSED");
  });
});

describe("POST /api/orders — rejecting bad requests", () => {
  it("requires JSON", async () => {
    const response = await postOrder(validOrderRequest(), {
      headers: { "Content-Type": "text/plain" },
    });
    expect(response.status).toBe(415);
    expect((await response.json()).error.code).toBe("unsupported_media_type");
  });

  it.each([null, "short", "has spaces in the key!", "x".repeat(129)])(
    "requires a well-formed Idempotency-Key (%s)",
    async (key) => {
      const response = await postOrder(validOrderRequest(), { key });
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("invalid_idempotency_key");
    },
  );

  it("rejects a body that is not JSON", async () => {
    const response = await postOrder(null, { rawBody: "{ not json" });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("invalid_json");
  });

  it("rejects an oversized body", async () => {
    const response = await postOrder(null, {
      rawBody: JSON.stringify({ padding: "x".repeat(20_000) }),
    });
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("payload_too_large");
  });

  it("explains which details are wrong", async () => {
    const response = await postOrder({
      ...validOrderRequest(),
      items: [{ productId: "not-a-product", size: "M", quantity: 1 }],
      customer: { ...validOrderRequest().customer, phone: "12345" },
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: {
        code: "validation_failed",
        message: "Some details need your attention.",
        fieldErrors: { phone: "Enter a valid 10-digit Indian mobile number." },
        itemErrors: ["An item in your bag is no longer available."],
      },
    });
  });

  it("does not accept online payment yet", async () => {
    const response = await postOrder({
      ...validOrderRequest(),
      paymentMethod: "prepaid",
    });
    expect(response.status).toBe(422);
    expect((await response.json()).error.fieldErrors.paymentMethod).toMatch(
      /isn't available yet/,
    );
  });

  it("does not create an order for a rejected request", async () => {
    const key = freshKey();
    const rejected = await postOrder(
      { ...validOrderRequest(), paymentMethod: "prepaid" },
      { key },
    );
    expect(rejected.status).toBe(422);

    // The key was not consumed, so the corrected request goes through.
    const accepted = await postOrder(validOrderRequest(), { key });
    expect(accepted.status).toBe(201);
  });
});

describe("POST /api/orders — rate limiting", () => {
  it("limits requests per client address", async () => {
    // The first address in X-Forwarded-For identifies the client.
    const client = fromAddress("203.0.113.7, 10.0.0.1");

    for (let i = 0; i < 10; i += 1) {
      const response = await postOrder(validOrderRequest(), client);
      expect(response.status).toBe(201);
    }

    const blocked = await postOrder(validOrderRequest(), client);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);

    // Another client is unaffected.
    const other = await postOrder(
      validOrderRequest(),
      fromAddress("203.0.113.8"),
    );
    expect(other.status).toBe(201);
  });

  it("counts invalid requests against the client that sent them", async () => {
    const client = fromAddress("203.0.113.9");
    for (let i = 0; i < 10; i += 1) {
      const response = await postOrder({ items: [] }, client);
      expect(response.status).toBe(422);
    }
    expect((await postOrder(validOrderRequest(), client)).status).toBe(429);
  });

  it("gives requests with no client address one shared allowance", async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await postOrder(validOrderRequest())).status).toBe(201);
    }
    expect((await postOrder(validOrderRequest())).status).toBe(429);
  });

  it("caps valid orders across all clients", async () => {
    for (let i = 0; i < 20; i += 1) {
      const response = await postOrder(
        validOrderRequest(),
        fromAddress(`198.51.100.${i}`),
      );
      expect(response.status).toBe(201);
    }
    const blocked = await postOrder(
      validOrderRequest(),
      fromAddress("198.51.100.200"),
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("does not let invalid requests use up everyone's allowance", async () => {
    // 60 malformed requests from many addresses...
    for (let i = 0; i < 60; i += 1) {
      const response = await postOrder(
        { items: [] },
        fromAddress(`192.0.2.${i}`),
      );
      expect(response.status).toBe(422);
    }
    // ...and a genuine customer can still order.
    const response = await postOrder(
      validOrderRequest(),
      fromAddress("198.51.100.1"),
    );
    expect(response.status).toBe(201);
  });
});

describe("POST /api/orders — sandbox fulfilment", () => {
  it("fails safely, without calling Qikink, while products are unmapped", async () => {
    vi.stubEnv("QIKINK_MODE", "sandbox");
    vi.stubEnv("QIKINK_CLIENT_ID", "client-id");
    vi.stubEnv("QIKINK_CLIENT_SECRET", "super-secret-value");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const response = await postOrder(validOrderRequest());
    const text = await response.text();

    expect(response.status).toBe(502);
    expect(JSON.parse(text)).toEqual({
      error: {
        code: "order_not_placed",
        message:
          "We couldn't place your order just now. Please try again in a moment.",
      },
    });
    // Internal details stay on the server.
    for (const internal of ["SKU", "Qikink", "qikink", "super-secret-value", "SFS-"]) {
      expect(text).not.toContain(internal);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("GET /api/orders/:id", () => {
  it("returns the order to the holder of its access token", async () => {
    const placed = await placeValidOrder();

    const response = await getOrder(placed.order.id, {
      bearer: placed.accessToken,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.order).toEqual(placed.order);
    expect(JSON.stringify(body)).not.toContain("accessTokenHash");
  });

  it("does not accept the access token in the URL", async () => {
    const placed = await placeValidOrder();
    const response = await getOrder(placed.order.id, {
      queryToken: placed.accessToken,
    });
    expect(response.status).toBe(404);
  });

  it("hides orders from anyone without the token", async () => {
    const placed = await placeValidOrder();
    const other = await placeValidOrder();

    const attempts = [
      await getOrder(placed.order.id),
      await getOrder(placed.order.id, { bearer: "guess" }),
      await getOrder(placed.order.id, { bearer: other.accessToken }),
      await getOrder("SFS-00000-00000", { bearer: placed.accessToken }),
      await getOrder("not-an-order", { bearer: placed.accessToken }),
    ];

    for (const response of attempts) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "order_not_found", message: "Order not found." },
      });
    }
  });
});
