"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { useCart } from "@/components/cart-provider";
import { ArrowIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import {
  CHECKOUT_FIELD_ORDER,
  INDIAN_STATES,
  validateOrderRequest,
  type CheckoutField,
  type FieldErrors,
} from "@/lib/order-schema";
import { FREE_SHIPPING_THRESHOLD, computeTotals } from "@/lib/pricing";
import { SUPPORT_EMAIL } from "@/lib/site";

/** The checkout fields that have an input on this form. */
type InputField = Exclude<CheckoutField, "paymentMethod">;
type FormValues = Record<InputField, string>;

const EMPTY_VALUES: FormValues = {
  name: "",
  email: "",
  phone: "",
  line1: "",
  line2: "",
  city: "",
  state: "",
  pincode: "",
};

/**
 * `name` attributes for the inputs. The form is sent with fetch, so these are
 * not submitted; browsers use them, with `autocomplete`, to offer saved details.
 */
const INPUT_NAMES: Record<InputField, string> = {
  name: "full-name",
  email: "email",
  phone: "phone",
  line1: "address-line1",
  line2: "address-line2",
  city: "city",
  state: "state",
  pincode: "postal-code",
};

type Notice =
  | { kind: "error"; text: string; details?: string[] }
  /** The order may or may not have gone through; it must not be repeated. */
  | { kind: "unconfirmed"; orderId: string };

const CONNECTION_ERROR =
  "We couldn't reach the store. Check your connection and try again.";
const UNEXPECTED_ERROR =
  "Something went wrong on our side. Please try again in a moment.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A random key identifying one checkout attempt (see handleSubmit). */
function newAttemptKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function readPlacedOrder(
  body: unknown,
): { orderId: string; accessToken: string } | null {
  if (!isRecord(body) || !isRecord(body.order)) return null;
  const orderId = body.order.id;
  const accessToken = body.accessToken;
  return typeof orderId === "string" && typeof accessToken === "string"
    ? { orderId, accessToken }
    : null;
}

type ApiError = {
  code: string;
  message: string;
  fieldErrors: FieldErrors;
  itemErrors: string[];
  orderId: string;
};

function readApiError(body: unknown): ApiError {
  const error = isRecord(body) && isRecord(body.error) ? body.error : {};

  const fieldErrors: FieldErrors = {};
  if (isRecord(error.fieldErrors)) {
    for (const field of CHECKOUT_FIELD_ORDER) {
      const message = error.fieldErrors[field];
      if (typeof message === "string") fieldErrors[field] = message;
    }
  }

  return {
    code: typeof error.code === "string" ? error.code : "",
    message: typeof error.message === "string" ? error.message : "",
    fieldErrors,
    itemErrors: Array.isArray(error.itemErrors)
      ? error.itemErrors.filter(
          (item): item is string => typeof item === "string",
        )
      : [],
    orderId: typeof error.orderId === "string" ? error.orderId : "",
  };
}

type FieldBinding = {
  id: string;
  name: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
  inputRef: (element: HTMLElement | null) => void;
};

function describedBy(id: string, hint: boolean, error: boolean) {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(
    Boolean,
  );
  return ids.length > 0 ? ids.join(" ") : undefined;
}

function TextField({
  binding,
  label,
  hint,
  optional = false,
  prefix,
  type = "text",
  inputMode,
  autoComplete,
}: {
  binding: FieldBinding;
  label: string;
  hint?: string;
  optional?: boolean;
  prefix?: string;
  type?: "text" | "email" | "tel";
  inputMode?: "text" | "email" | "tel" | "numeric";
  autoComplete: string;
}) {
  const { id, name, value, error, onChange, inputRef } = binding;

  return (
    <div className={error ? "field field-invalid" : "field"}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="field-optional"> (optional)</span>}
      </label>
      <div className="field-control">
        {prefix && (
          <span className="field-prefix" aria-hidden="true">
            {prefix}
          </span>
        )}
        <input
          id={id}
          name={name}
          ref={inputRef}
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required={!optional}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, Boolean(hint), Boolean(error))}
        />
      </div>
      {hint && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

function SelectField({
  binding,
  label,
  placeholder,
  options,
  autoComplete,
}: {
  binding: FieldBinding;
  label: string;
  placeholder: string;
  options: readonly string[];
  autoComplete: string;
}) {
  const { id, name, value, error, onChange, inputRef } = binding;

  return (
    <div className={error ? "field field-invalid" : "field"}>
      <label htmlFor={id}>{label}</label>
      <div className="field-control">
        <select
          id={id}
          name={name}
          ref={inputRef}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, false, Boolean(error))}
        >
          <option value="">{placeholder}</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export default function CheckoutForm() {
  const router = useRouter();
  const { lines, isReady, openCart, clearCart } = useCart();
  const formId = useId();

  const [values, setValues] = useState<FormValues>(EMPTY_VALUES);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [placed, setPlaced] = useState(false);

  const inputs = useRef<Partial<Record<InputField, HTMLElement | null>>>({});
  const inFlight = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);

  function bind(field: InputField): FieldBinding {
    return {
      id: `${formId}-${field}`,
      name: INPUT_NAMES[field],
      value: values[field],
      error: fieldErrors[field],
      onChange: (value) => {
        setValues((current) => ({ ...current, [field]: value }));
        setFieldErrors((current) => {
          if (!current[field]) return current;
          const next = { ...current };
          delete next[field];
          return next;
        });
      },
      inputRef: (element) => {
        inputs.current[field] = element;
      },
    };
  }

  /** Show validation problems and move focus to the first field to fix. */
  function showProblems(errors: FieldErrors, itemErrors: string[]) {
    setFieldErrors(errors);

    // Problems that have no input on this form are listed with the message.
    const details = [...itemErrors];
    if (errors.paymentMethod) details.push(errors.paymentMethod);

    const firstField = CHECKOUT_FIELD_ORDER.find(
      (field): field is InputField =>
        field !== "paymentMethod" && Boolean(errors[field]),
    );

    if (details.length > 0) {
      setNotice({
        kind: "error",
        text: "Your order needs a change before it can be placed.",
        details,
      });
    } else if (firstField) {
      setNotice({ kind: "error", text: "Please check the highlighted details." });
    } else {
      setNotice({ kind: "error", text: UNEXPECTED_ERROR });
    }

    if (firstField) inputs.current[firstField]?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    // The same validator runs again on the server; this copy only gives
    // instant feedback. Prices are not sent — the server prices the order.
    const validation = validateOrderRequest({
      items: lines.map(({ productId, size, quantity }) => ({
        productId,
        size,
        quantity,
      })),
      customer: {
        name: values.name,
        email: values.email,
        phone: values.phone,
      },
      shippingAddress: {
        line1: values.line1,
        line2: values.line2,
        city: values.city,
        state: values.state,
        pincode: values.pincode,
      },
      paymentMethod: "cod",
    });

    if (!validation.ok) {
      showProblems(validation.fieldErrors, validation.itemErrors);
      return;
    }

    // Identical details always go out under the same key, so repeating a
    // submission (a double click, or a retry after a dropped connection) can
    // never create a second order. Changing anything starts a new attempt.
    const payload = JSON.stringify(validation.value);
    if (attempt.current?.payload !== payload) {
      attempt.current = { payload, key: newAttemptKey() };
    }
    const { key } = attempt.current;

    inFlight.current = true;
    setSubmitting(true);
    setFieldErrors({});
    setNotice(null);

    try {
      let response: Response;
      try {
        response = await fetch("/api/orders", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: payload,
        });
      } catch {
        setNotice({ kind: "error", text: CONNECTION_ERROR });
        return;
      }

      const body: unknown = await response.json().catch(() => null);

      if (response.ok) {
        const placedOrder = readPlacedOrder(body);
        if (!placedOrder) {
          setNotice({ kind: "error", text: UNEXPECTED_ERROR });
          return;
        }
        setPlaced(true);
        clearCart();
        // The access token travels in the URL fragment, which browsers never
        // send to a server, so it stays out of request logs.
        router.replace(
          `/orders/${encodeURIComponent(placedOrder.orderId)}#${placedOrder.accessToken}`,
        );
        return;
      }

      const error = readApiError(body);

      if (error.code === "validation_failed") {
        showProblems(error.fieldErrors, error.itemErrors);
      } else if (error.code === "order_unconfirmed" && error.orderId) {
        setNotice({ kind: "unconfirmed", orderId: error.orderId });
      } else {
        if (error.code === "idempotency_key_reused") attempt.current = null;
        setNotice({ kind: "error", text: error.message || UNEXPECTED_ERROR });
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  if (placed) {
    return (
      <p className="checkout-status" role="status">
        Order placed. Taking you to your confirmation…
      </p>
    );
  }

  if (!isReady) {
    return (
      <p className="checkout-status" role="status">
        Loading your bag…
      </p>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="checkout-empty">
        <h2>Your bag is empty.</h2>
        <p>Add a piece to your bag and come back here to check out.</p>
        <Link className="dark-button" href="/#collection">
          Explore the collection <ArrowIcon />
        </Link>
      </div>
    );
  }

  const totals = computeTotals(
    lines.map(({ product, quantity }) => ({
      unitPrice: product.price,
      quantity,
    })),
  );

  return (
    <form className="checkout-layout" onSubmit={handleSubmit} noValidate>
      <div className="checkout-fields">
        <div
          className="checkout-group"
          role="group"
          aria-labelledby={`${formId}-contact`}
        >
          <h2 id={`${formId}-contact`}>Contact</h2>
          <TextField
            binding={bind("name")}
            label="Full name"
            autoComplete="name"
          />
          <TextField
            binding={bind("email")}
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
          />
          <TextField
            binding={bind("phone")}
            label="Mobile number"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            prefix="+91"
            hint="10-digit Indian mobile number."
          />
        </div>

        <div
          className="checkout-group"
          role="group"
          aria-labelledby={`${formId}-delivery`}
        >
          <h2 id={`${formId}-delivery`}>Delivery address</h2>
          <TextField
            binding={bind("line1")}
            label="Address"
            hint="House or flat number, building and street."
            autoComplete="address-line1"
          />
          <TextField
            binding={bind("line2")}
            label="Area or landmark"
            optional
            autoComplete="address-line2"
          />
          <div className="field-row">
            <TextField
              binding={bind("city")}
              label="City"
              autoComplete="address-level2"
            />
            <TextField
              binding={bind("pincode")}
              label="PIN code"
              inputMode="numeric"
              autoComplete="postal-code"
            />
          </div>
          <SelectField
            binding={bind("state")}
            label="State"
            placeholder="Select a state"
            options={INDIAN_STATES}
            autoComplete="address-level1"
          />
          <p className="field-hint">We deliver within India only.</p>
        </div>

        <div
          className="checkout-group"
          role="group"
          aria-labelledby={`${formId}-payment`}
        >
          <h2 id={`${formId}-payment`}>Payment</h2>
          <div className="payment-method">
            <strong>Cash on delivery</strong>
            <p>
              Pay {formatPrice(totals.total)} when your order arrives. Online
              payment isn&apos;t available yet.
            </p>
          </div>
        </div>
      </div>

      <aside className="checkout-summary" aria-labelledby={`${formId}-summary`}>
        <div className="checkout-summary-heading">
          <h2 id={`${formId}-summary`}>Your order</h2>
          <button
            type="button"
            className="text-button"
            onClick={openCart}
            disabled={submitting}
          >
            Edit bag
          </button>
        </div>

        <ul className="summary-lines">
          {lines.map(({ product, size, quantity }) => (
            <li className="summary-line" key={`${product.id}::${size}`}>
              <div className="cart-thumb">
                <Image
                  src={product.image}
                  alt=""
                  fill
                  sizes="56px"
                  unoptimized
                />
              </div>
              <div>
                <h3>{product.name}</h3>
                <span>
                  Size {size} · Qty {quantity}
                </span>
              </div>
              <strong>{formatPrice(product.price * quantity)}</strong>
            </li>
          ))}
        </ul>

        <dl className="summary-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>{formatPrice(totals.subtotal)}</dd>
          </div>
          <div>
            <dt>Delivery</dt>
            <dd>
              {totals.shipping === 0 ? "Free" : formatPrice(totals.shipping)}
            </dd>
          </div>
          <div className="summary-total">
            <dt>Total</dt>
            <dd>{formatPrice(totals.total)}</dd>
          </div>
        </dl>
        <p className="summary-note">
          Prices include all taxes. Delivery is free on orders of{" "}
          {formatPrice(FREE_SHIPPING_THRESHOLD)} or more.
        </p>

        {notice?.kind === "error" && (
          <div className="form-alert" role="alert">
            <p>{notice.text}</p>
            {notice.details && (
              <ul>
                {notice.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {notice?.kind === "unconfirmed" && (
          <div className="form-alert" role="alert">
            <p>
              We couldn&apos;t confirm your order, so please don&apos;t place
              it again. Email{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the
              reference <strong>{notice.orderId}</strong> and we&apos;ll check
              it for you.
            </p>
          </div>
        )}

        <button
          type="submit"
          className="dark-button checkout-button"
          disabled={submitting}
        >
          {submitting ? "Placing your order…" : "Place test order"}
          <ArrowIcon />
        </button>
        <p className="summary-note summary-note-center">
          This is a test order. Nothing will be charged, made or shipped.
        </p>
      </aside>
    </form>
  );
}
