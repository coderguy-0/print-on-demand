import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import CheckoutForm from "@/components/checkout-form";
import { ArrowIcon } from "@/components/icons";
import TestModeNotice from "@/components/test-mode-notice";
import {
  getCheckoutConfig,
  reportCheckoutConfigProblem,
} from "@/lib/server/checkout-config";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  // Checkout is switched on and off with environment variables, so decide per
  // request rather than baking the answer in at build time.
  await connection();
  const config = getCheckoutConfig();
  reportCheckoutConfigProblem(config);

  return (
    <main className="product-page checkout-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Checkout</span>
      </nav>

      <header className="checkout-heading">
        <p className="eyebrow">Checkout</p>
        <h1>
          Delivery <em>details</em>
        </h1>
      </header>

      {config.enabled ? (
        <>
          {/* Every order is a test order until live orders are supported. */}
          <TestModeNotice>
            This checkout is being tested. Orders placed here are not real:
            nothing will be charged, made or shipped.
          </TestModeNotice>
          <CheckoutForm />
        </>
      ) : (
        <div className="checkout-empty">
          <h2>Checkout isn&apos;t open yet.</h2>
          <p>
            We&apos;re still setting up ordering, so we can&apos;t take orders
            just yet. Your bag is saved on this device in the meantime.
          </p>
          <Link className="dark-button" href="/#collection">
            Back to the collection <ArrowIcon />
          </Link>
          {process.env.NODE_ENV === "development" && (
            <p className="developer-note">
              <strong>Developer note</strong>
              {config.detail}
            </p>
          )}
        </div>
      )}
    </main>
  );
}
