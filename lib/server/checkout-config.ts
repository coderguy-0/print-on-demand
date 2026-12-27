import "server-only";

// ---------------------------------------------------------------------------
// Checkout configuration (server-only, read from environment variables).
//
//   CHECKOUT_MODE   disabled (default) | test
//   QIKINK_MODE     mock (default)     | sandbox      (used when checkout is on)
//
// Checkout is OFF unless it is explicitly switched on, so a deployment with
// no configuration can never take orders by accident.
//
// LIVE ORDERS ARE NOT SUPPORTED YET — and that is enforced here, not just
// documented. Before live mode can be allowed the store still needs:
//   - a payment gateway with server-side payment verification,
//   - persistent order storage (orders are currently kept in memory and are
//     lost on restart),
//   - customer notifications, and
//   - a Qikink integration verified end-to-end with sample fulfilment.
// See the README milestones. Until those exist, asking for live mode closes
// checkout rather than opening it.
// ---------------------------------------------------------------------------

/** Where test orders are sent for fulfilment. */
export type FulfilmentMode = "mock" | "sandbox";

export type CheckoutDisabledReason =
  | "not_enabled"
  | "live_not_supported"
  | "invalid_configuration";

export type EnabledCheckoutConfig = {
  enabled: true;
  /** Every order is a test order until live mode exists. */
  mode: "test";
  fulfilment: FulfilmentMode;
};

export type DisabledCheckoutConfig = {
  enabled: false;
  reason: CheckoutDisabledReason;
  /** Operator-facing explanation. Never show this to shoppers. */
  detail: string;
};

export type CheckoutConfig = EnabledCheckoutConfig | DisabledCheckoutConfig;

type Env = Record<string, string | undefined>;

function read(env: Env, key: string): string {
  return (env[key] ?? "").trim();
}

function disabled(
  reason: CheckoutDisabledReason,
  detail: string,
): DisabledCheckoutConfig {
  return { enabled: false, reason, detail };
}

const LIVE_NOT_SUPPORTED_DETAIL =
  "Live orders are not supported yet: payments, persistent order storage and a verified Qikink integration are required first (see README). Checkout stays closed.";

export function getCheckoutConfig(env: Env = process.env): CheckoutConfig {
  const checkoutMode = read(env, "CHECKOUT_MODE").toLowerCase();

  if (checkoutMode === "" || checkoutMode === "disabled") {
    return disabled(
      "not_enabled",
      "Checkout is switched off. Set CHECKOUT_MODE=test to try the order flow.",
    );
  }

  if (checkoutMode === "live") {
    // Deliberate hard stop; see the note at the top of this file.
    return disabled("live_not_supported", LIVE_NOT_SUPPORTED_DETAIL);
  }

  if (checkoutMode !== "test") {
    return disabled(
      "invalid_configuration",
      `Unrecognised CHECKOUT_MODE "${checkoutMode}". Use "disabled" or "test".`,
    );
  }

  const qikinkMode = read(env, "QIKINK_MODE").toLowerCase() || "mock";

  if (qikinkMode === "mock") {
    return { enabled: true, mode: "test", fulfilment: "mock" };
  }

  if (qikinkMode === "live") {
    return disabled("live_not_supported", LIVE_NOT_SUPPORTED_DETAIL);
  }

  if (qikinkMode === "sandbox") {
    if (!read(env, "QIKINK_CLIENT_ID") || !read(env, "QIKINK_CLIENT_SECRET")) {
      return disabled(
        "invalid_configuration",
        "QIKINK_MODE=sandbox needs QIKINK_CLIENT_ID and QIKINK_CLIENT_SECRET (sandbox credentials). Use QIKINK_MODE=mock to test without Qikink.",
      );
    }
    return { enabled: true, mode: "test", fulfilment: "sandbox" };
  }

  return disabled(
    "invalid_configuration",
    `Unrecognised QIKINK_MODE "${qikinkMode}". Use "mock" or "sandbox".`,
  );
}

const warned = new Set<string>();

/**
 * Log why checkout is closed, once per distinct problem, so a misconfiguration
 * is visible to the operator without flooding the logs. The default
 * "not enabled" state is expected and is not logged.
 */
export function reportCheckoutConfigProblem(config: CheckoutConfig): void {
  if (config.enabled || config.reason === "not_enabled") return;
  if (warned.has(config.detail)) return;
  warned.add(config.detail);
  console.warn(`[checkout] ${config.detail}`);
}
