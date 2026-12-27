"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowIcon } from "@/components/icons";
import TestModeNotice from "@/components/test-mode-notice";
import { formatPrice } from "@/lib/format";
import type { PublicOrder } from "@/lib/order-schema";
import { SUPPORT_EMAIL } from "@/lib/site";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; order: PublicOrder }
  | { status: "not_found" }
  | { status: "error" };

const ACCESS_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

const STATUS_COPY: Record<
  PublicOrder["status"],
  { eyebrow: string; lead: string }
> = {
  confirmed: {
    eyebrow: "Order confirmed",
    lead: "We've received your order.",
  },
  processing: {
    eyebrow: "Order received",
    lead: "We're still confirming your order.",
  },
  failed: {
    eyebrow: "Order not completed",
    lead: "There was a problem with this order and it has not been confirmed.",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function loadOrder(
  orderId: string,
  signal: AbortSignal,
): Promise<LoadState> {
  // The private access token arrives in the URL fragment (see
  // checkout-form.tsx) and is sent on as a header, never in a URL.
  const accessToken = window.location.hash.slice(1);
  if (!ACCESS_TOKEN_PATTERN.test(accessToken)) return { status: "not_found" };

  const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal,
  });

  if (response.status === 404) return { status: "not_found" };
  if (!response.ok) return { status: "error" };

  const body: unknown = await response.json();
  if (!isRecord(body) || !isRecord(body.order)) return { status: "error" };
  return { status: "ready", order: body.order as PublicOrder };
}

function formatPlacedAt(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
}

export default function OrderConfirmation({ orderId }: { orderId: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    loadOrder(orderId, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setState(next);
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });

    return () => controller.abort();
  }, [orderId, attempt]);

  if (state.status === "loading") {
    return (
      <p className="checkout-status" role="status">
        Loading your order…
      </p>
    );
  }

  if (state.status === "not_found") {
    return (
      <div className="checkout-empty">
        <h1>We can&apos;t find this order.</h1>
        <p>
          The link may be incomplete, or the order may no longer be available.
          For help with an order, email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with your
          order number.
        </p>
        <Link className="dark-button" href="/#collection">
          Back to the collection <ArrowIcon />
        </Link>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="checkout-empty">
        <h1>We couldn&apos;t load your order.</h1>
        <p>Check your connection and try again.</p>
        <button
          type="button"
          className="dark-button"
          onClick={() => {
            setState({ status: "loading" });
            setAttempt((current) => current + 1);
          }}
        >
          Try again <ArrowIcon />
        </button>
      </div>
    );
  }

  const { order } = state;
  const copy = STATUS_COPY[order.status] ?? STATUS_COPY.processing;
  const firstName = order.customer.name.split(" ")[0];
  const placedAt = formatPlacedAt(order.createdAt);
  const address = order.shippingAddress;

  return (
    <>
      <header className="checkout-heading">
        <p className="eyebrow">{copy.eyebrow}</p>
        <h1>
          Thank you, <em>{firstName}.</em>
        </h1>
        <p className="order-lead">
          {copy.lead} Your order number is{" "}
          <strong className="order-number">{order.id}</strong>.
        </p>
      </header>

      {order.test && (
        <TestModeNotice>
          This was a test order. Nothing has been charged, and nothing will be
          made or shipped.
        </TestModeNotice>
      )}

      <div className="order-sections">
        <section className="order-section order-items">
          <h2>Items</h2>
          <ul className="order-lines">
            {order.lines.map((line) => (
              <li key={`${line.productId}::${line.size}`}>
                <div>
                  <h3>{line.name}</h3>
                  <span>
                    Size {line.size} · Qty {line.quantity} ·{" "}
                    {formatPrice(line.unitPrice)} each
                  </span>
                </div>
                <strong>{formatPrice(line.lineTotal)}</strong>
              </li>
            ))}
          </ul>
          <dl className="summary-totals">
            <div>
              <dt>Subtotal</dt>
              <dd>{formatPrice(order.totals.subtotal)}</dd>
            </div>
            <div>
              <dt>Delivery</dt>
              <dd>
                {order.totals.shipping === 0
                  ? "Free"
                  : formatPrice(order.totals.shipping)}
              </dd>
            </div>
            <div className="summary-total">
              <dt>Total</dt>
              <dd>{formatPrice(order.totals.total)}</dd>
            </div>
          </dl>
        </section>

        <section className="order-section">
          <h2>Delivering to</h2>
          <p>
            {order.customer.name}
            <br />
            {address.line1}
            <br />
            {address.line2 && (
              <>
                {address.line2}
                <br />
              </>
            )}
            {address.city}, {address.state} {address.pincode}
            <br />
            India
          </p>
        </section>

        <section className="order-section">
          <h2>Payment</h2>
          <p>
            Cash on delivery
            <br />
            {formatPrice(order.totals.total)} due when your order arrives.
          </p>
        </section>

        <section className="order-section">
          <h2>Contact</h2>
          <p>
            {order.customer.email}
            <br />
            +91 {order.customer.phone}
          </p>
        </section>

        {placedAt && (
          <section className="order-section">
            <h2>Placed</h2>
            <p>{placedAt}</p>
          </section>
        )}
      </div>

      <div className="order-actions">
        <Link className="dark-button" href="/#collection">
          Continue shopping <ArrowIcon />
        </Link>
        <p>
          Questions about your order? Email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with your
          order number.
        </p>
      </div>
    </>
  );
}
