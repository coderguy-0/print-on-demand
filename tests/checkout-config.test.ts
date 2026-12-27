import { describe, expect, it } from "vitest";
import { getCheckoutConfig } from "@/lib/server/checkout-config";

const SANDBOX_CREDENTIALS = {
  QIKINK_CLIENT_ID: "client-id",
  QIKINK_CLIENT_SECRET: "client-secret",
};

describe("getCheckoutConfig", () => {
  it("keeps checkout closed when nothing is configured", () => {
    expect(getCheckoutConfig({})).toMatchObject({
      enabled: false,
      reason: "not_enabled",
    });
    expect(getCheckoutConfig({ CHECKOUT_MODE: "disabled" })).toMatchObject({
      enabled: false,
      reason: "not_enabled",
    });
    expect(getCheckoutConfig({ CHECKOUT_MODE: "  " })).toMatchObject({
      enabled: false,
      reason: "not_enabled",
    });
  });

  it("opens test checkout with mock fulfilment by default", () => {
    expect(getCheckoutConfig({ CHECKOUT_MODE: "test" })).toEqual({
      enabled: true,
      mode: "test",
      fulfilment: "mock",
    });
    expect(
      getCheckoutConfig({ CHECKOUT_MODE: " TEST ", QIKINK_MODE: "Mock" }),
    ).toEqual({ enabled: true, mode: "test", fulfilment: "mock" });
  });

  it("uses the Qikink sandbox only when credentials are present", () => {
    expect(
      getCheckoutConfig({
        CHECKOUT_MODE: "test",
        QIKINK_MODE: "sandbox",
        ...SANDBOX_CREDENTIALS,
      }),
    ).toEqual({ enabled: true, mode: "test", fulfilment: "sandbox" });

    for (const env of [
      { CHECKOUT_MODE: "test", QIKINK_MODE: "sandbox" },
      {
        CHECKOUT_MODE: "test",
        QIKINK_MODE: "sandbox",
        QIKINK_CLIENT_ID: "client-id",
      },
      {
        CHECKOUT_MODE: "test",
        QIKINK_MODE: "sandbox",
        QIKINK_CLIENT_ID: "client-id",
        QIKINK_CLIENT_SECRET: "   ",
      },
    ]) {
      expect(getCheckoutConfig(env)).toMatchObject({
        enabled: false,
        reason: "invalid_configuration",
      });
    }
  });

  // The safety property of this milestone: there is no configuration that
  // makes the store accept live orders.
  it.each([
    { CHECKOUT_MODE: "live" },
    { CHECKOUT_MODE: "LIVE", ...SANDBOX_CREDENTIALS },
    { CHECKOUT_MODE: "live", QIKINK_MODE: "live", ...SANDBOX_CREDENTIALS },
    { CHECKOUT_MODE: "test", QIKINK_MODE: "live", ...SANDBOX_CREDENTIALS },
  ])("refuses live mode: %o", (env) => {
    expect(getCheckoutConfig(env)).toMatchObject({
      enabled: false,
      reason: "live_not_supported",
    });
  });

  it("closes checkout on unrecognised values rather than guessing", () => {
    for (const env of [
      { CHECKOUT_MODE: "production" },
      { CHECKOUT_MODE: "true" },
      { CHECKOUT_MODE: "test", QIKINK_MODE: "staging" },
    ]) {
      expect(getCheckoutConfig(env)).toMatchObject({
        enabled: false,
        reason: "invalid_configuration",
      });
    }
  });

  it("never returns an enabled configuration that is not test mode", () => {
    const checkoutModes = ["", "disabled", "test", "live", "prod", "TEST"];
    const qikinkModes = [undefined, "mock", "sandbox", "live", "other"];
    for (const CHECKOUT_MODE of checkoutModes) {
      for (const QIKINK_MODE of qikinkModes) {
        const config = getCheckoutConfig({
          CHECKOUT_MODE,
          QIKINK_MODE,
          ...SANDBOX_CREDENTIALS,
        });
        if (config.enabled) {
          expect(config.mode).toBe("test");
          expect(["mock", "sandbox"]).toContain(config.fulfilment);
        }
      }
    }
  });
});
