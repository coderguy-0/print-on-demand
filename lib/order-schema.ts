// ---------------------------------------------------------------------------
// Order request schema + validation.
//
// This module is deliberately free of server-only code so the checkout form
// and the order API validate with exactly the same rules. The browser uses it
// for instant feedback; the server runs it again on every request and treats
// the browser's copy as untrusted.
//
// Note there is no price anywhere in an order request: the server prices every
// order from the catalogue.
// ---------------------------------------------------------------------------

import {
  MAX_ORDER_LINES,
  MAX_QUANTITY_PER_LINE,
  type OrderTotals,
} from "@/lib/pricing";
import { getProductById } from "@/lib/products";

/** States and union territories of India, used for delivery addresses. */
export const INDIAN_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
] as const;

/**
 * Payment methods the order API accepts today. Online ("prepaid") payment is
 * added with the payment gateway milestone, where payment must be verified
 * server-side before a fulfilment order is created.
 */
export type PaymentMethod = "cod";

export type OrderLineInput = {
  productId: string;
  size: string;
  quantity: number;
};

export type CustomerContact = {
  name: string;
  email: string;
  /** 10-digit Indian mobile number, without country code. */
  phone: string;
};

export type ShippingAddress = {
  line1: string;
  /** Empty string when not provided. */
  line2: string;
  city: string;
  state: string;
  pincode: string;
};

export type OrderRequest = {
  items: OrderLineInput[];
  customer: CustomerContact;
  shippingAddress: ShippingAddress;
  paymentMethod: PaymentMethod;
};

/**
 * Matches order numbers such as "SFS-7K2M9-QX4PD": two groups of five
 * characters from an alphabet without I, L, O or U, so they are easy to read
 * aloud and hard to mistype. Generated in lib/server/orders.ts.
 */
export const ORDER_ID_PATTERN =
  /^SFS-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;

/** One priced line of a placed order. */
export type OrderLine = {
  productId: string;
  name: string;
  size: string;
  quantity: number;
  /** Catalogue price per unit (INR) at the moment the order was placed. */
  unitPrice: number;
  lineTotal: number;
};

/**
 * A placed order as the order API returns it to its customer. Internal and
 * supplier details are never part of this shape.
 */
export type PublicOrder = {
  /** Order number, e.g. "SFS-7K2M9-QX4PD". */
  id: string;
  createdAt: string;
  /** True for a test order: nothing is charged, made or shipped. */
  test: boolean;
  status: "confirmed" | "processing" | "failed";
  currency: "INR";
  lines: OrderLine[];
  customer: CustomerContact;
  shippingAddress: ShippingAddress & { country: "IN" };
  payment: { method: PaymentMethod; status: "due_on_delivery" };
  totals: OrderTotals;
};

export type CheckoutField =
  | keyof CustomerContact
  | keyof ShippingAddress
  | "paymentMethod";

/** The order in which fields appear on the checkout form. */
export const CHECKOUT_FIELD_ORDER: readonly CheckoutField[] = [
  "name",
  "email",
  "phone",
  "line1",
  "line2",
  "city",
  "state",
  "pincode",
  "paymentMethod",
];

export type FieldErrors = Partial<Record<CheckoutField, string>>;

export type OrderValidationResult =
  | { ok: true; value: OrderRequest }
  | { ok: false; fieldErrors: FieldErrors; itemErrors: string[] };

const NAME_MAX_LENGTH = 80;
const EMAIL_MAX_LENGTH = 254;
const ADDRESS_LINE_MAX_LENGTH = 120;
const CITY_MAX_LENGTH = 60;

/** Upper bound on raw cart lines we are willing to inspect in one request. */
const MAX_RAW_ITEMS = 100;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MOBILE_PATTERN = /^[6-9]\d{9}$/;
const PINCODE_PATTERN = /^[1-9]\d{5}$/;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Trim, replace control characters and collapse runs of whitespace. */
function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Reduce a typed phone number to a bare 10-digit mobile number where possible.
 * Accepts common ways of writing an Indian number: "+91 98765 43210",
 * "09876543210", "98765-43210".
 */
export function normalisePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

function validateItems(rawItems: unknown, errors: Set<string>): OrderLineInput[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    errors.add("Your bag is empty.");
    return [];
  }
  if (rawItems.length > MAX_RAW_ITEMS) {
    errors.add("Your bag has too many items to check out in one order.");
    return [];
  }

  // Lines for the same product + size are merged, so the per-line quantity
  // limit cannot be sidestepped by repeating a line.
  const merged = new Map<string, OrderLineInput>();

  for (const rawItem of rawItems) {
    if (!isRecord(rawItem)) {
      errors.add("An item in your bag could not be read.");
      continue;
    }

    const productId =
      typeof rawItem.productId === "string" ? rawItem.productId : "";
    const product = getProductById(productId);
    if (!product) {
      errors.add("An item in your bag is no longer available.");
      continue;
    }

    const size = typeof rawItem.size === "string" ? rawItem.size : "";
    if (!product.sizes.includes(size)) {
      errors.add(`${product.name} is not available in the selected size.`);
      continue;
    }

    const quantity = rawItem.quantity;
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      errors.add(`Choose a valid quantity for ${product.name}.`);
      continue;
    }

    const key = `${product.id}::${size}`;
    const existing = merged.get(key);
    merged.set(key, {
      productId: product.id,
      size,
      quantity: (existing?.quantity ?? 0) + quantity,
    });
  }

  for (const line of merged.values()) {
    if (line.quantity > MAX_QUANTITY_PER_LINE) {
      const name = getProductById(line.productId)?.name ?? "an item";
      errors.add(
        `You can order up to ${MAX_QUANTITY_PER_LINE} of ${name} (size ${line.size}) at a time.`,
      );
    }
  }

  if (merged.size > MAX_ORDER_LINES) {
    errors.add(
      `An order can contain up to ${MAX_ORDER_LINES} different items.`,
    );
  }

  return [...merged.values()];
}

/**
 * Validate and normalise an untrusted order request.
 *
 * On success the returned value contains only known, cleaned fields — any
 * extra properties on the input (for example a client-supplied price) are
 * dropped.
 */
export function validateOrderRequest(input: unknown): OrderValidationResult {
  const body = isRecord(input) ? input : {};
  const rawCustomer = isRecord(body.customer) ? body.customer : {};
  const rawAddress = isRecord(body.shippingAddress) ? body.shippingAddress : {};

  const fieldErrors: FieldErrors = {};
  const itemErrorSet = new Set<string>();

  const items = validateItems(body.items, itemErrorSet);

  // --- Contact -------------------------------------------------------------
  const name = cleanText(rawCustomer.name);
  if (name.length < 2) {
    fieldErrors.name = "Enter your full name.";
  } else if (name.length > NAME_MAX_LENGTH) {
    fieldErrors.name = `Name must be ${NAME_MAX_LENGTH} characters or fewer.`;
  }

  const email = cleanText(rawCustomer.email);
  if (!email) {
    fieldErrors.email = "Enter your email address.";
  } else if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    fieldErrors.email = "Enter a valid email address.";
  }

  const phone = normalisePhone(cleanText(rawCustomer.phone));
  if (!phone) {
    fieldErrors.phone = "Enter your mobile number.";
  } else if (!MOBILE_PATTERN.test(phone)) {
    fieldErrors.phone = "Enter a valid 10-digit Indian mobile number.";
  }

  // --- Delivery address ----------------------------------------------------
  const line1 = cleanText(rawAddress.line1);
  if (!line1) {
    fieldErrors.line1 = "Enter your address.";
  } else if (line1.length > ADDRESS_LINE_MAX_LENGTH) {
    fieldErrors.line1 = `Address line must be ${ADDRESS_LINE_MAX_LENGTH} characters or fewer.`;
  }

  const line2 = cleanText(rawAddress.line2);
  if (line2.length > ADDRESS_LINE_MAX_LENGTH) {
    fieldErrors.line2 = `Address line must be ${ADDRESS_LINE_MAX_LENGTH} characters or fewer.`;
  }

  const city = cleanText(rawAddress.city);
  if (!city) {
    fieldErrors.city = "Enter your city.";
  } else if (city.length > CITY_MAX_LENGTH) {
    fieldErrors.city = `City must be ${CITY_MAX_LENGTH} characters or fewer.`;
  }

  const state = cleanText(rawAddress.state);
  if (!state) {
    fieldErrors.state = "Select your state.";
  } else if (!(INDIAN_STATES as readonly string[]).includes(state)) {
    fieldErrors.state = "Select a state from the list.";
  }

  const pincode = cleanText(rawAddress.pincode).replace(/\s/g, "");
  if (!pincode) {
    fieldErrors.pincode = "Enter your PIN code.";
  } else if (!PINCODE_PATTERN.test(pincode)) {
    fieldErrors.pincode = "Enter a valid 6-digit PIN code.";
  }

  // --- Payment -------------------------------------------------------------
  const paymentMethod = body.paymentMethod;
  if (paymentMethod === "prepaid") {
    fieldErrors.paymentMethod =
      "Online payment isn't available yet. Please choose cash on delivery.";
  } else if (paymentMethod !== "cod") {
    fieldErrors.paymentMethod = "Choose a payment method.";
  }

  const itemErrors = [...itemErrorSet];
  if (Object.keys(fieldErrors).length > 0 || itemErrors.length > 0) {
    return { ok: false, fieldErrors, itemErrors };
  }

  return {
    ok: true,
    value: {
      items,
      customer: { name, email, phone },
      shippingAddress: { line1, line2, city, state, pincode },
      paymentMethod: "cod",
    },
  };
}
