import { beforeEach, describe, expect, it } from "vitest";
import type { Order } from "@/lib/server/order-types";
import {
  FulfilmentError,
  buildQikinkOrderPayload,
  resetQikinkTokenCache,
  submitOrderToFulfilment,
  toQikinkOrderNumber,
} from "@/lib/server/qikink";
import {
  qikinkCatalogue,
  type QikinkCatalogue,
} from "@/lib/server/qikink-catalogue";
import {
  FAKE_QIKINK_CLIENT_ID as CLIENT_ID,
  FAKE_QIKINK_CLIENT_SECRET as CLIENT_SECRET,
  createFakeQikink,
  jsonResponse,
  type FakeQikink,
} from "./fake-qikink";

// The adapter is tested against a stand-in for Qikink's API; see
// tests/fake-qikink.ts for what that does and does not prove.

const ENV = { QIKINK_CLIENT_ID: CLIENT_ID, QIKINK_CLIENT_SECRET: CLIENT_SECRET };

const MY_PRODUCTS_CATALOGUE: QikinkCatalogue = {
  "sf-heavyweight-tee": {
    source: "my-products",
    skuBySize: { M: "STORE-SKU-TEE-M", L: "STORE-SKU-TEE-L" },
  },
};

const BLANK_CATALOGUE: QikinkCatalogue = {
  "sf-heavyweight-tee": {
    source: "catalogue",
    skuBySize: { M: "BLANK-TEE-M" },
    printTypeId: 1,
    designs: [
      {
        designCode: "sf-front-01",
        placementSku: "fr",
        designUrl: "https://cdn.example/artwork/front.png",
        mockupUrl: "https://cdn.example/mockups/front.jpg",
        widthInches: 10,
        heightInches: 12,
      },
      {
        designCode: "sf-back-01",
        placementSku: "bk",
        designUrl: "https://cdn.example/artwork/back.png",
        mockupUrl: "https://cdn.example/mockups/back.jpg",
      },
    ],
  },
};

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: "SFS-7K2M9-QX4PD",
    createdAt: "2026-12-27T10:00:00.000Z",
    test: true,
    currency: "INR",
    lines: [
      {
        productId: "sf-heavyweight-tee",
        name: "The Heavyweight Tee",
        size: "M",
        quantity: 2,
        unitPrice: 899,
        lineTotal: 1798,
      },
    ],
    customer: {
      name: "Asha Devi Rao",
      email: "asha@example.com",
      phone: "9876543210",
    },
    shippingAddress: {
      line1: "12 Lake View Road",
      line2: "",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
      country: "IN",
    },
    payment: { method: "cod", status: "due_on_delivery" },
    totals: { subtotal: 1798, shipping: 0, total: 1798 },
    fulfilment: { status: "pending" },
    accessTokenHash: "0".repeat(64),
    ...overrides,
  };
}

async function expectFulfilmentError(
  promise: Promise<unknown>,
): Promise<FulfilmentError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(FulfilmentError);
    return error as FulfilmentError;
  }
  throw new Error("expected a FulfilmentError");
}

beforeEach(() => resetQikinkTokenCache());

describe("toQikinkOrderNumber", () => {
  it("removes separators to fit Qikink's alphanumeric, 15-character limit", () => {
    const orderNumber = toQikinkOrderNumber("SFS-7K2M9-QX4PD");
    expect(orderNumber).toBe("SFS7K2M9QX4PD");
    expect(orderNumber).toMatch(/^[A-Za-z0-9]{1,15}$/);
  });

  it("refuses an order number that cannot fit", () => {
    expect(() => toQikinkOrderNumber("SFS-1234567890-ABCDEF")).toThrow(
      FulfilmentError,
    );
    expect(() => toQikinkOrderNumber("---")).toThrow(FulfilmentError);
  });
});

describe("buildQikinkOrderPayload", () => {
  it("maps an order that uses My Products SKUs", () => {
    expect(buildQikinkOrderPayload(makeOrder(), MY_PRODUCTS_CATALOGUE)).toEqual({
      order_number: "SFS7K2M9QX4PD",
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
        last_name: "Devi Rao",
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
  });

  it("sends the design with the order for catalogue SKUs", () => {
    const payload = buildQikinkOrderPayload(makeOrder(), BLANK_CATALOGUE);
    expect(payload.line_items).toEqual([
      {
        search_from_my_products: 0,
        quantity: "2",
        price: "899",
        sku: "BLANK-TEE-M",
        print_type_id: 1,
        designs: [
          {
            design_code: "sf-front-01",
            width_inches: "10",
            height_inches: "12",
            placement_sku: "fr",
            design_link: "https://cdn.example/artwork/front.png",
            mockup_link: "https://cdn.example/mockups/front.jpg",
          },
          {
            design_code: "sf-back-01",
            width_inches: "",
            height_inches: "",
            placement_sku: "bk",
            design_link: "https://cdn.example/artwork/back.png",
            mockup_link: "https://cdn.example/mockups/back.jpg",
          },
        ],
      },
    ]);
  });

  it("keeps last_name and address2 present even when empty", () => {
    const payload = buildQikinkOrderPayload(
      makeOrder({
        customer: {
          name: "Asha",
          email: "asha@example.com",
          phone: "9876543210",
        },
      }),
      MY_PRODUCTS_CATALOGUE,
    );
    expect(payload.shipping_address.first_name).toBe("Asha");
    expect(payload.shipping_address.last_name).toBe("");
    expect(payload.shipping_address.address2).toBe("");
  });

  it("charges the full order total, delivery included, on delivery", () => {
    const payload = buildQikinkOrderPayload(
      makeOrder({ totals: { subtotal: 899, shipping: 79, total: 978 } }),
      MY_PRODUCTS_CATALOGUE,
    );
    expect(payload.gateway).toBe("COD");
    expect(payload.total_order_value).toBe("978");
  });

  it("refuses to build a payload when any item has no SKU mapping", () => {
    const order = makeOrder({
      lines: [
        ...makeOrder().lines,
        {
          productId: "sf-heavyweight-tee",
          name: "The Heavyweight Tee",
          size: "XL",
          quantity: 1,
          unitPrice: 899,
          lineTotal: 899,
        },
        {
          productId: "sf-canvas-tote",
          name: "Daily Canvas Tote",
          size: "One size",
          quantity: 1,
          unitPrice: 599,
          lineTotal: 599,
        },
      ],
    });

    expect(() => buildQikinkOrderPayload(order, MY_PRODUCTS_CATALOGUE)).toThrow(
      /sf-heavyweight-tee \(size XL\), sf-canvas-tote \(size One size\)/,
    );
  });

  it("ships with an empty mapping, so sample products can never be sent", () => {
    expect(qikinkCatalogue).toEqual({});
    expect(() => buildQikinkOrderPayload(makeOrder())).toThrow(FulfilmentError);
  });
});

describe("submitOrderToFulfilment — mock", () => {
  it("accepts the order without any network call", async () => {
    const qikink = createFakeQikink();
    const result = await submitOrderToFulfilment(makeOrder(), "mock", {
      fetch: qikink.fetch,
      env: {},
    });

    expect(result).toEqual({
      provider: "qikink",
      mode: "mock",
      providerOrderId: "MOCK-SFS7K2M9QX4PD",
    });
    expect(qikink.calls).toHaveLength(0);
  });
});

describe("submitOrderToFulfilment — sandbox", () => {
  const deps = (qikink: FakeQikink) => ({
    fetch: qikink.fetch,
    env: ENV,
    catalogue: MY_PRODUCTS_CATALOGUE,
  });

  it("requests a token, then creates the order", async () => {
    const qikink = createFakeQikink();
    const result = await submitOrderToFulfilment(
      makeOrder(),
      "sandbox",
      deps(qikink),
    );

    expect(result).toEqual({
      provider: "qikink",
      mode: "sandbox",
      providerOrderId: "7451136",
    });

    const [tokenCall, createCall] = qikink.calls;
    expect(qikink.calls).toHaveLength(2);

    expect(tokenCall.url).toBe("https://sandbox.qikink.com/api/token");
    expect(tokenCall.method).toBe("POST");
    expect(tokenCall.headers.get("content-type")).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(Object.fromEntries(new URLSearchParams(tokenCall.body))).toEqual({
      ClientId: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    });

    expect(createCall.url).toBe("https://sandbox.qikink.com/api/order/create");
    expect(createCall.method).toBe("POST");
    expect(createCall.headers.get("content-type")).toBe("application/json");
    expect(createCall.headers.get("ClientId")).toBe(CLIENT_ID);
    expect(createCall.headers.get("Accesstoken")).toBe("access-token-1");
    expect(JSON.parse(createCall.body)).toEqual(
      buildQikinkOrderPayload(makeOrder(), MY_PRODUCTS_CATALOGUE),
    );
    // The secret travels only in the token request body.
    expect(createCall.body).not.toContain(CLIENT_SECRET);
    expect([...createCall.headers.values()]).not.toContain(CLIENT_SECRET);
  });

  it("only ever talks to the sandbox host", async () => {
    const qikink = createFakeQikink();
    await submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink));
    for (const call of qikink.calls) {
      expect(new URL(call.url).origin).toBe("https://sandbox.qikink.com");
    }
  });

  it("reuses the access token for later orders", async () => {
    const qikink = createFakeQikink();
    await submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink));
    const second = await submitOrderToFulfilment(
      makeOrder({ id: "SFS-AAAAA-BBBBB" }),
      "sandbox",
      deps(qikink),
    );

    expect(second.providerOrderId).toBe("7451137");
    expect(qikink.count("/api/token")).toBe(1);
    expect(qikink.count("/api/order/create")).toBe(2);
  });

  it("refreshes a rejected token once and retries", async () => {
    const qikink = createFakeQikink();
    await submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink));
    qikink.expireToken();

    const result = await submitOrderToFulfilment(
      makeOrder({ id: "SFS-AAAAA-BBBBB" }),
      "sandbox",
      deps(qikink),
    );

    expect(result.providerOrderId).toBe("7451137");
    expect(qikink.count("/api/token")).toBe(2);
    // First order, the rejected attempt, then the successful retry.
    expect(qikink.count("/api/order/create")).toBe(3);
  });

  it("reports wrong credentials without attempting to create an order", async () => {
    const qikink = createFakeQikink();
    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", {
        ...deps(qikink),
        env: { ...ENV, QIKINK_CLIENT_SECRET: "wrong" },
      }),
    );

    expect(error.message).toMatch(/did not issue an access token \(HTTP 401/);
    expect(error.outcomeUnknown).toBe(false);
    expect(qikink.count("/api/order/create")).toBe(0);
    expect(error.message).not.toContain("wrong");
  });

  it("requires credentials", async () => {
    const qikink = createFakeQikink();
    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", {
        ...deps(qikink),
        env: {},
      }),
    );
    expect(error.message).toMatch(/credentials are not configured/);
    expect(qikink.calls).toHaveLength(0);
  });

  it("does not contact Qikink when the order has unmapped items", async () => {
    const qikink = createFakeQikink();
    await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", {
        ...deps(qikink),
        catalogue: {},
      }),
    );
    expect(qikink.calls).toHaveLength(0);
  });

  it("treats an error status in the response body as a rejection", async () => {
    const qikink = createFakeQikink();
    qikink.failCreateWith(() =>
      jsonResponse(200, { error: "Invalid SKU", status_code: "400" }),
    );

    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink)),
    );
    expect(error.message).toMatch(/did not confirm the order \(HTTP 200: Invalid SKU\)/);
    expect(error.outcomeUnknown).toBe(false);
  });

  it("treats a 4xx response as a definite rejection", async () => {
    const qikink = createFakeQikink();
    qikink.failCreateWith(() => jsonResponse(422, { message: "Bad request" }));

    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink)),
    );
    expect(error.outcomeUnknown).toBe(false);
  });

  it.each([
    ["a server error", () => jsonResponse(500, { error: "Server error" })],
    ["a success without an order id", () => jsonResponse(200, { message: "OK" })],
    ["a non-JSON success", () => new Response("<html>ok</html>", { status: 200 })],
    [
      "a dropped connection",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ])("flags the outcome as unknown after %s", async (_label, respond) => {
    const qikink = createFakeQikink();
    qikink.failCreateWith(respond);

    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink)),
    );
    expect(error.outcomeUnknown).toBe(true);
  });

  it("knows nothing was created when the token request fails", async () => {
    const qikink = createFakeQikink();
    qikink.failTokenWith(() => {
      throw new TypeError("fetch failed");
    });

    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink)),
    );
    expect(error.outcomeUnknown).toBe(false);
    expect(qikink.count("/api/order/create")).toBe(0);
  });

  it("keeps Qikink's error text short and on one line in our logs", async () => {
    // The text comes from another system, so it must not be able to add
    // lines to (or flood) the operator's log.
    const qikink = createFakeQikink();
    qikink.failCreateWith(() =>
      jsonResponse(200, {
        error: `Invalid SKU\r\n[orders] forged log line\u2028\u0000${"x".repeat(5000)}`,
        status_code: "400",
      }),
    );

    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink)),
    );

    expect(error.message).toContain("Invalid SKU [orders] forged log line");
    expect(error.message).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
    expect(error.message.length).toBeLessThan(400);
  });

  it("never includes customer details in error messages", async () => {
    const qikink = createFakeQikink();
    qikink.failCreateWith(() => jsonResponse(500, { error: "Server error" }));

    const error = await expectFulfilmentError(
      submitOrderToFulfilment(makeOrder(), "sandbox", deps(qikink)),
    );
    for (const secret of [
      "asha@example.com",
      "9876543210",
      "Lake View",
      CLIENT_SECRET,
    ]) {
      expect(error.message).not.toContain(secret);
    }
  });
});

describe("submitOrderToFulfilment — live orders", () => {
  it.each(["mock", "sandbox"] as const)(
    "refuses a non-test order in %s mode",
    async (mode) => {
      const qikink = createFakeQikink();
      const error = await expectFulfilmentError(
        submitOrderToFulfilment(makeOrder({ test: false }), mode, {
          fetch: qikink.fetch,
          env: ENV,
          catalogue: MY_PRODUCTS_CATALOGUE,
        }),
      );
      expect(error.message).toMatch(/non-test order/);
      expect(qikink.calls).toHaveLength(0);
    },
  );
});
