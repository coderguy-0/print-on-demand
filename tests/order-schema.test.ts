import { describe, expect, it } from "vitest";
import {
  INDIAN_STATES,
  normalisePhone,
  validateOrderRequest,
} from "@/lib/order-schema";
import { MAX_QUANTITY_PER_LINE } from "@/lib/pricing";
import { validOrderRequest } from "./helpers";

function expectInvalid(input: unknown) {
  const result = validateOrderRequest(input);
  if (result.ok) throw new Error("expected the request to be rejected");
  return result;
}

function expectValid(input: unknown) {
  const result = validateOrderRequest(input);
  if (!result.ok) {
    throw new Error(
      `expected the request to be accepted: ${JSON.stringify(result)}`,
    );
  }
  return result.value;
}

describe("validateOrderRequest — accepted requests", () => {
  it("accepts a valid request unchanged", () => {
    expect(expectValid(validOrderRequest())).toEqual(validOrderRequest());
  });

  it("cleans whitespace and control characters", () => {
    const value = expectValid({
      ...validOrderRequest(),
      customer: {
        name: "  Asha   Rao\n",
        email: " asha@example.com ",
        phone: "9876543210",
      },
      shippingAddress: {
        line1: "12\tLake View Road ",
        line2: undefined,
        city: " Bengaluru ",
        state: "Karnataka",
        pincode: "560 001",
      },
    });

    expect(value.customer.name).toBe("Asha Rao");
    expect(value.customer.email).toBe("asha@example.com");
    expect(value.shippingAddress).toEqual({
      line1: "12 Lake View Road",
      line2: "",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
    });
  });

  it.each([
    ["+91 98765 43210", "9876543210"],
    ["09876543210", "9876543210"],
    ["98765-43210", "9876543210"],
    ["919876543210", "9876543210"],
    // A 10-digit number that merely starts with 91 is left alone.
    ["9198765432", "9198765432"],
  ])("normalises the phone number %s", (typed, expected) => {
    expect(normalisePhone(typed)).toBe(expected);
    const value = expectValid({
      ...validOrderRequest(),
      customer: { ...validOrderRequest().customer, phone: typed },
    });
    expect(value.customer.phone).toBe(expected);
  });

  it("merges repeated lines for the same product and size", () => {
    const value = expectValid({
      ...validOrderRequest(),
      items: [
        { productId: "sf-heavyweight-tee", size: "M", quantity: 2 },
        { productId: "sf-heavyweight-tee", size: "L", quantity: 1 },
        { productId: "sf-heavyweight-tee", size: "M", quantity: 3 },
      ],
    });

    expect(value.items).toEqual([
      { productId: "sf-heavyweight-tee", size: "M", quantity: 5 },
      { productId: "sf-heavyweight-tee", size: "L", quantity: 1 },
    ]);
  });

  it("drops fields it does not know, including client-supplied prices", () => {
    const value = expectValid({
      ...validOrderRequest(),
      items: [
        {
          productId: "sf-heavyweight-tee",
          size: "M",
          quantity: 1,
          price: 1,
          unitPrice: 1,
        },
      ],
      total: 1,
      totals: { total: 1 },
      test: false,
    });

    expect(value).toEqual(validOrderRequest());
    expect(JSON.stringify(value)).not.toContain("price");
  });

  it("accepts every listed state and union territory", () => {
    expect(INDIAN_STATES).toHaveLength(36);
    for (const state of INDIAN_STATES) {
      expectValid({
        ...validOrderRequest(),
        shippingAddress: { ...validOrderRequest().shippingAddress, state },
      });
    }
  });
});

describe("validateOrderRequest — items", () => {
  it.each([
    ["a missing bag", undefined],
    ["an empty bag", []],
    ["a bag that is not a list", { productId: "sf-heavyweight-tee" }],
  ])("rejects %s", (_label, items) => {
    const result = expectInvalid({ ...validOrderRequest(), items });
    expect(result.itemErrors).toEqual(["Your bag is empty."]);
  });

  it("rejects an unknown product", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      items: [{ productId: "not-a-product", size: "M", quantity: 1 }],
    });
    expect(result.itemErrors).toEqual([
      "An item in your bag is no longer available.",
    ]);
  });

  it("rejects a size the product is not sold in", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      // The tee is not sold in XXL; the tote is "One size" only.
      items: [
        { productId: "sf-heavyweight-tee", size: "XXL", quantity: 1 },
        { productId: "sf-canvas-tote", size: "M", quantity: 1 },
      ],
    });
    expect(result.itemErrors).toEqual([
      "The Heavyweight Tee is not available in the selected size.",
      "Daily Canvas Tote is not available in the selected size.",
    ]);
  });

  it.each([0, -1, 1.5, "2", null, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects the quantity %s",
    (quantity) => {
      const result = expectInvalid({
        ...validOrderRequest(),
        items: [{ productId: "sf-heavyweight-tee", size: "M", quantity }],
      });
      expect(result.itemErrors).toEqual([
        "Choose a valid quantity for The Heavyweight Tee.",
      ]);
    },
  );

  it("enforces the per-item limit, including across repeated lines", () => {
    expectValid({
      ...validOrderRequest(),
      items: [
        {
          productId: "sf-heavyweight-tee",
          size: "M",
          quantity: MAX_QUANTITY_PER_LINE,
        },
      ],
    });

    const overLimit = expectInvalid({
      ...validOrderRequest(),
      items: [
        {
          productId: "sf-heavyweight-tee",
          size: "M",
          quantity: MAX_QUANTITY_PER_LINE,
        },
        { productId: "sf-heavyweight-tee", size: "M", quantity: 1 },
      ],
    });
    expect(overLimit.itemErrors).toEqual([
      "You can order up to 10 of The Heavyweight Tee (size M) at a time.",
    ]);
  });

  it("reports a repeated problem only once", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      items: [
        { productId: "gone-1", size: "M", quantity: 1 },
        { productId: "gone-2", size: "M", quantity: 1 },
      ],
    });
    expect(result.itemErrors).toHaveLength(1);
  });

  it("rejects an absurdly long list of items", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      items: Array.from({ length: 101 }, () => ({
        productId: "sf-heavyweight-tee",
        size: "M",
        quantity: 1,
      })),
    });
    expect(result.itemErrors).toEqual([
      "Your bag has too many items to check out in one order.",
    ]);
  });
});

describe("validateOrderRequest — customer and address", () => {
  it("reports every missing field", () => {
    const result = expectInvalid({ items: validOrderRequest().items });
    expect(result.fieldErrors).toEqual({
      name: "Enter your full name.",
      email: "Enter your email address.",
      phone: "Enter your mobile number.",
      line1: "Enter your address.",
      city: "Enter your city.",
      state: "Select your state.",
      pincode: "Enter your PIN code.",
      paymentMethod: "Choose a payment method.",
    });
    expect(result.itemErrors).toEqual([]);
  });

  it.each([
    "not-an-email",
    "missing@tld",
    "two@@example.com",
    "spaces in@example.com",
    `${"a".repeat(250)}@example.com`,
  ])("rejects the email %s", (email) => {
    const result = expectInvalid({
      ...validOrderRequest(),
      customer: { ...validOrderRequest().customer, email },
    });
    expect(result.fieldErrors).toEqual({
      email: "Enter a valid email address.",
    });
  });

  it.each([
    "12345", // too short
    "5876543210", // Indian mobile numbers start 6-9
    "98765432101234", // too long
    "+1 415 555 0100", // not an Indian number
  ])("rejects the phone number %s", (phone) => {
    const result = expectInvalid({
      ...validOrderRequest(),
      customer: { ...validOrderRequest().customer, phone },
    });
    expect(result.fieldErrors).toEqual({
      phone: "Enter a valid 10-digit Indian mobile number.",
    });
  });

  it.each(["56000", "5600011", "060001", "56000A"])(
    "rejects the PIN code %s",
    (pincode) => {
      const result = expectInvalid({
        ...validOrderRequest(),
        shippingAddress: { ...validOrderRequest().shippingAddress, pincode },
      });
      expect(result.fieldErrors).toEqual({
        pincode: "Enter a valid 6-digit PIN code.",
      });
    },
  );

  it("rejects a state that is not on the list", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      shippingAddress: {
        ...validOrderRequest().shippingAddress,
        state: "Atlantis",
      },
    });
    expect(result.fieldErrors).toEqual({
      state: "Select a state from the list.",
    });
  });

  it("rejects over-long values instead of silently truncating them", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      customer: { ...validOrderRequest().customer, name: "A".repeat(81) },
      shippingAddress: {
        ...validOrderRequest().shippingAddress,
        line1: "B".repeat(121),
        line2: "C".repeat(121),
        city: "D".repeat(61),
      },
    });
    expect(Object.keys(result.fieldErrors).sort()).toEqual([
      "city",
      "line1",
      "line2",
      "name",
    ]);
  });

  it("treats non-string values as missing", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      customer: { name: 42, email: ["a@b.co"], phone: 9876543210 },
    });
    expect(Object.keys(result.fieldErrors).sort()).toEqual([
      "email",
      "name",
      "phone",
    ]);
  });
});

describe("validateOrderRequest — payment and shape", () => {
  it("does not accept online payment yet", () => {
    const result = expectInvalid({
      ...validOrderRequest(),
      paymentMethod: "prepaid",
    });
    expect(result.fieldErrors).toEqual({
      paymentMethod:
        "Online payment isn't available yet. Please choose cash on delivery.",
    });
  });

  it.each([null, undefined, "order", 42, [], true])(
    "rejects a body of %s without throwing",
    (body) => {
      const result = expectInvalid(body);
      expect(result.itemErrors).toEqual(["Your bag is empty."]);
      expect(result.fieldErrors.name).toBeDefined();
    },
  );
});
