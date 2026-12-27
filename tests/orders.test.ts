import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { ORDER_ID_PATTERN, type OrderLineInput } from "@/lib/order-schema";
import * as orderStore from "@/lib/server/order-store";
import { getOrder, resetOrderStore } from "@/lib/server/order-store";
import type { Order } from "@/lib/server/order-types";
import {
  generateOrderId,
  getOrderForViewer,
  placeOrder,
  toPublicOrder,
} from "@/lib/server/orders";
import {
  FulfilmentError,
  toQikinkOrderNumber,
  type FulfilmentResult,
  type SubmitOrder,
} from "@/lib/server/qikink";
import { validOrderRequest } from "./helpers";

const KEY = "checkout-attempt-0001";

function acceptingSubmit() {
  return vi.fn<SubmitOrder>(async (order, mode) => ({
    provider: "qikink",
    mode,
    providerOrderId: `SUPPLIER-${order.id}`,
  }));
}

async function placeValid(
  overrides: Partial<Parameters<typeof placeOrder>[1]> = {},
  request = validOrderRequest(),
) {
  return placeOrder(request, {
    idempotencyKey: KEY,
    fulfilment: "mock",
    ...overrides,
  });
}

function expectPlaced(outcome: Awaited<ReturnType<typeof placeOrder>>) {
  if (outcome.kind !== "created" && outcome.kind !== "replayed") {
    throw new Error(`expected a placed order, got "${outcome.kind}"`);
  }
  return outcome;
}

let errorLog: MockInstance<typeof console.error>;

beforeEach(() => {
  resetOrderStore();
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("generateOrderId", () => {
  it("produces readable order numbers that fit Qikink's limit", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 2000; i += 1) {
      const id = generateOrderId();
      expect(id).toMatch(ORDER_ID_PATTERN);
      expect(id).not.toMatch(/[ILOU]/);
      expect(toQikinkOrderNumber(id)).toMatch(/^[A-Z0-9]{13}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(2000);
  });
});

describe("placeOrder", () => {
  it("prices the order from the catalogue and records it", async () => {
    const { order, accessToken, kind } = expectPlaced(await placeValid());

    expect(kind).toBe("created");
    expect(order.id).toMatch(ORDER_ID_PATTERN);
    expect(order.test).toBe(true);
    expect(order.currency).toBe("INR");
    expect(order.lines).toEqual([
      {
        productId: "sf-heavyweight-tee",
        name: "The Heavyweight Tee",
        size: "M",
        quantity: 1,
        unitPrice: 899,
        lineTotal: 899,
      },
    ]);
    expect(order.totals).toEqual({ subtotal: 899, shipping: 79, total: 978 });
    expect(order.payment).toEqual({ method: "cod", status: "due_on_delivery" });
    expect(order.shippingAddress.country).toBe("IN");
    expect(order.fulfilment).toMatchObject({
      status: "submitted",
      provider: "qikink",
      mode: "mock",
      providerOrderId: `MOCK-${toQikinkOrderNumber(order.id)}`,
    });

    // Only a hash of the access token is kept with the order.
    expect(accessToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(order.accessTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(order)).not.toContain(accessToken);

    expect(await getOrder(order.id)).toEqual(order);
  });

  it("prices from the catalogue even if the request object carries prices", async () => {
    // The validator already strips unknown fields; this checks the order
    // builder does not depend on that and never reads a price from a request.
    const tampered = {
      productId: "sf-heavyweight-tee",
      size: "M",
      quantity: 2,
      price: 1,
      unitPrice: 1,
      lineTotal: 1,
    } as OrderLineInput;

    const { order } = expectPlaced(
      await placeValid({}, validOrderRequest({ items: [tampered] })),
    );

    expect(order.lines).toEqual([
      {
        productId: "sf-heavyweight-tee",
        name: "The Heavyweight Tee",
        size: "M",
        quantity: 2,
        unitPrice: 899,
        lineTotal: 1798,
      },
    ]);
    expect(order.totals).toEqual({ subtotal: 1798, shipping: 0, total: 1798 });
  });

  it("delivers free once the subtotal reaches the threshold", async () => {
    const { order } = expectPlaced(
      await placeValid(
        {},
        validOrderRequest({
          items: [
            { productId: "sf-everyday-hoodie", size: "L", quantity: 1 },
            { productId: "sf-canvas-tote", size: "One size", quantity: 2 },
          ],
        }),
      ),
    );
    expect(order.totals).toEqual({ subtotal: 2997, shipping: 0, total: 2997 });
  });

  it("gives every order its own number and access token", async () => {
    const first = expectPlaced(await placeValid({ idempotencyKey: `${KEY}-a` }));
    const second = expectPlaced(await placeValid({ idempotencyKey: `${KEY}-b` }));
    expect(first.order.id).not.toBe(second.order.id);
    expect(first.accessToken).not.toBe(second.accessToken);
  });
});

describe("placeOrder — duplicate protection", () => {
  it("replays a finished attempt instead of ordering twice", async () => {
    const submit = acceptingSubmit();
    const first = expectPlaced(await placeValid({ submit }));
    const again = expectPlaced(await placeValid({ submit }));

    expect(first.kind).toBe("created");
    expect(again.kind).toBe("replayed");
    expect(again.order.id).toBe(first.order.id);
    expect(again.accessToken).toBe(first.accessToken);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("treats the same order written differently as the same attempt", async () => {
    const submit = acceptingSubmit();
    const items = [
      { productId: "sf-heavyweight-tee", size: "M", quantity: 1 },
      { productId: "sf-canvas-tote", size: "One size", quantity: 1 },
    ];
    await placeValid({ submit }, validOrderRequest({ items }));
    const again = await placeValid(
      { submit },
      validOrderRequest({ items: [...items].reverse() }),
    );

    expect(again.kind).toBe("replayed");
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("rejects a key that is reused for a different order", async () => {
    const submit = acceptingSubmit();
    await placeValid({ submit });
    const other = await placeValid(
      { submit },
      validOrderRequest({
        items: [{ productId: "sf-heavyweight-tee", size: "M", quantity: 2 }],
      }),
    );

    expect(other).toEqual({ kind: "key_reused" });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("lets only one of two simultaneous requests through", async () => {
    let release!: (result: FulfilmentResult) => void;
    const submit = vi.fn<SubmitOrder>(
      () =>
        new Promise<FulfilmentResult>((resolve) => {
          release = resolve;
        }),
    );

    const first = placeValid({ submit });
    const second = await placeValid({ submit });
    expect(second).toEqual({ kind: "in_progress" });

    // The claim and the save are awaited before the supplier is called.
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    release({ provider: "qikink", mode: "mock", providerOrderId: "SUPPLIER-1" });

    expect((await first).kind).toBe("created");
    expect(submit).toHaveBeenCalledTimes(1);
  });
});

describe("placeOrder — when the supplier definitely rejects the order", () => {
  it("records the failure and retries as the same order", async () => {
    const submit = vi
      .fn<SubmitOrder>()
      .mockRejectedValueOnce(new FulfilmentError("Qikink said no"))
      .mockImplementation(async (order, mode) => ({
        provider: "qikink",
        mode,
        providerOrderId: `SUPPLIER-${order.id}`,
      }));

    const failed = await placeValid({ submit });
    if (failed.kind !== "fulfilment_failed") {
      throw new Error(`expected a failure, got "${failed.kind}"`);
    }

    const stored = await getOrder(failed.orderId);
    expect(stored?.fulfilment).toMatchObject({
      status: "failed",
      mode: "mock",
      error: "Qikink said no",
      outcomeUnknown: false,
    });

    const retried = expectPlaced(await placeValid({ submit }));
    expect(retried.kind).toBe("created");
    // The retry is the SAME order, so the supplier sees one order number.
    expect(retried.order.id).toBe(failed.orderId);
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[0][0].id).toBe(failed.orderId);
    expect(submit.mock.calls[1][0].id).toBe(failed.orderId);
    expect((await getOrder(failed.orderId))?.fulfilment.status).toBe(
      "submitted",
    );
  });

  it("can fail and be retried more than once", async () => {
    const submit = vi
      .fn<SubmitOrder>()
      .mockRejectedValueOnce(new FulfilmentError("first failure"))
      .mockRejectedValueOnce(new FulfilmentError("second failure"))
      .mockImplementation(acceptingSubmit());

    const first = await placeValid({ submit });
    const second = await placeValid({ submit });
    const third = expectPlaced(await placeValid({ submit }));

    expect(first.kind).toBe("fulfilment_failed");
    expect(second.kind).toBe("fulfilment_failed");
    expect(first).toEqual(second);
    expect(third.kind).toBe("created");
  });

  it("logs the order number but never customer details", async () => {
    const submit = vi
      .fn<SubmitOrder>()
      .mockRejectedValueOnce(new FulfilmentError("Qikink said no"));

    const failed = await placeValid({ submit });
    if (failed.kind !== "fulfilment_failed") throw new Error("expected failure");

    const logged = errorLog.mock.calls.flat().join(" ");
    expect(logged).toContain(failed.orderId);
    expect(logged).toContain("Qikink said no");
    for (const detail of ["Asha", "asha@example.com", "9876543210", "Lake View"]) {
      expect(logged).not.toContain(detail);
    }
  });
});

describe("placeOrder — when the outcome is unknown", () => {
  // If we cannot tell whether the supplier received an order, sending it
  // again could make and ship it twice. It must wait for a person instead.
  it.each([
    [
      "the supplier call times out",
      new FulfilmentError("timed out", { outcomeUnknown: true }),
    ],
    ["the failure is not understood", new Error("socket hang up")],
  ])("holds the order for review when %s", async (_label, failure) => {
    const submit = vi.fn<SubmitOrder>().mockRejectedValueOnce(failure);

    const outcome = await placeValid({ submit });
    if (outcome.kind !== "needs_review") {
      throw new Error(`expected a review hold, got "${outcome.kind}"`);
    }

    expect(outcome.orderId).toMatch(ORDER_ID_PATTERN);
    expect((await getOrder(outcome.orderId))?.fulfilment).toMatchObject({
      status: "failed",
      outcomeUnknown: true,
    });
    expect(errorLog.mock.calls.flat().join(" ")).toMatch(/OUTCOME UNKNOWN/);
  });

  it("never resubmits it, however often the customer retries", async () => {
    const submit = vi
      .fn<SubmitOrder>()
      .mockRejectedValueOnce(
        new FulfilmentError("timed out", { outcomeUnknown: true }),
      )
      .mockImplementation(acceptingSubmit());

    const first = await placeValid({ submit });
    const second = await placeValid({ submit });
    const third = await placeValid({ submit });

    expect(first.kind).toBe("needs_review");
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(submit).toHaveBeenCalledTimes(1);
  });
});

describe("placeOrder — when our own record-keeping fails", () => {
  // With the temporary in-memory store these failures cannot happen, but a
  // database can be unreachable. Whatever happens to our records, an order
  // the supplier may hold must never be reported as failed or sent again.
  const storeDown = () => new Error("database unavailable");

  /** Let the first save (the new order) through and fail the next one. */
  function failSecondSave() {
    const realSave = orderStore.saveOrder;
    return vi
      .spyOn(orderStore, "saveOrder")
      .mockImplementationOnce(realSave)
      .mockRejectedValueOnce(storeDown());
  }

  it("holds an order the supplier accepted but we could not record", async () => {
    const submit = acceptingSubmit();
    failSecondSave();

    const outcome = await placeValid({ submit });
    if (outcome.kind !== "needs_review") {
      throw new Error(`expected a review hold, got "${outcome.kind}"`);
    }

    // The supplier's reference is logged so the order can be reconciled.
    const logged = errorLog.mock.calls.flat().join(" ");
    expect(logged).toContain(`${outcome.orderId} WAS ACCEPTED`);
    expect(logged).toContain(`SUPPLIER-${outcome.orderId}`);

    // Retrying must not send it to the supplier a second time.
    const retry = await placeValid({ submit });
    expect(retry.kind).toBe("in_progress");
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("holds an order whose failure could not be recorded", async () => {
    const submit = vi
      .fn<SubmitOrder>()
      .mockRejectedValueOnce(new FulfilmentError("Invalid SKU"))
      .mockImplementation(acceptingSubmit());
    failSecondSave();

    const outcome = await placeValid({ submit });
    expect(outcome.kind).toBe("needs_review");

    const retry = await placeValid({ submit });
    expect(retry.kind).toBe("in_progress");
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("holds an earlier attempt whose order record has gone missing", async () => {
    const submit = acceptingSubmit();
    const placed = expectPlaced(await placeValid({ submit }));
    vi.spyOn(orderStore, "getOrder").mockResolvedValue(undefined);

    // Not "try again with a new order": that would order it twice.
    const replay = await placeValid({ submit });

    expect(replay).toEqual({ kind: "needs_review", orderId: placed.order.id });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("reports an error, having ordered nothing, if the store fails first", async () => {
    const submit = acceptingSubmit();
    vi.spyOn(orderStore, "claimIdempotencyKey").mockRejectedValueOnce(
      storeDown(),
    );

    await expect(placeValid({ submit })).rejects.toThrow("database unavailable");
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("getOrderForViewer", () => {
  it("returns the order only for the matching access token", async () => {
    const { order, accessToken } = expectPlaced(await placeValid());

    expect(await getOrderForViewer(order.id, accessToken)).toEqual(order);

    for (const token of [
      undefined,
      null,
      "",
      "wrong-token",
      accessToken.slice(0, -1),
      `${accessToken}x`,
      order.accessTokenHash,
    ]) {
      expect(await getOrderForViewer(order.id, token)).toBeUndefined();
    }
  });

  it("does not let one customer's token open another order", async () => {
    const first = expectPlaced(await placeValid({ idempotencyKey: `${KEY}-a` }));
    const second = expectPlaced(await placeValid({ idempotencyKey: `${KEY}-b` }));
    expect(
      await getOrderForViewer(second.order.id, first.accessToken),
    ).toBeUndefined();
  });

  it("returns nothing for unknown or malformed order numbers", async () => {
    const { accessToken } = expectPlaced(await placeValid());
    for (const id of ["SFS-00000-00000", "", "../../etc/passwd", "sfs-abcde-fghjk"]) {
      expect(await getOrderForViewer(id, accessToken)).toBeUndefined();
    }
  });
});

describe("toPublicOrder", () => {
  it("exposes what the customer needs and nothing internal", async () => {
    const { order } = expectPlaced(await placeValid());
    const view = toPublicOrder(order);

    expect(Object.keys(view).sort()).toEqual([
      "createdAt",
      "currency",
      "customer",
      "id",
      "lines",
      "payment",
      "shippingAddress",
      "status",
      "test",
      "totals",
    ]);
    expect(view.status).toBe("confirmed");
    expect(JSON.stringify(view)).not.toContain(order.accessTokenHash);
    expect(JSON.stringify(view)).not.toContain("MOCK-");
  });

  it.each<[Order["fulfilment"], string]>([
    [{ status: "pending" }, "processing"],
    [
      {
        status: "failed",
        mode: "sandbox",
        failedAt: "2026-12-27T10:00:00.000Z",
        error: "Invalid SKU for client 42",
        outcomeUnknown: false,
      },
      "failed",
    ],
  ])("maps fulfilment %o to a customer-facing status", async (fulfilment, status) => {
    const { order } = expectPlaced(await placeValid());
    const view = toPublicOrder({ ...order, fulfilment });
    expect(view.status).toBe(status);
    expect(JSON.stringify(view)).not.toContain("Invalid SKU");
  });
});
