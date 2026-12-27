// ---------------------------------------------------------------------------
// A stand-in for Qikink's sandbox API, used by the tests.
//
// It enforces the behaviour described in public integration notes (see
// lib/server/qikink.ts). Tests against it prove the adapter does what those
// notes describe. They cannot prove the notes match Qikink's real API — only
// a sandbox order with real credentials can do that.
// ---------------------------------------------------------------------------

export const FAKE_QIKINK_CLIENT_ID = "test-client-id";
export const FAKE_QIKINK_CLIENT_SECRET = "test-client-secret";

const CLIENT_ID = FAKE_QIKINK_CLIENT_ID;
const CLIENT_SECRET = FAKE_QIKINK_CLIENT_SECRET;

type RecordedCall = { url: string; method: string; headers: Headers; body: string };

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Create a fresh fake Qikink. Pass `fetch` wherever the adapter would use the real one. */
export function createFakeQikink() {
  const calls: RecordedCall[] = [];
  let issuedTokens = 0;
  let currentToken = "";
  let nextOrderId = 7451136;
  let createOverride: (() => Response | Promise<Response>) | undefined;
  let tokenOverride: (() => Response | Promise<Response>) | undefined;

  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    const headers = new Headers(init.headers);
    const body = typeof init.body === "string" ? init.body : "";
    calls.push({ url, method: init.method ?? "GET", headers, body });

    if (url === "https://sandbox.qikink.com/api/token") {
      if (tokenOverride) return tokenOverride();
      const form = new URLSearchParams(body);
      const formEncoded =
        headers.get("content-type") === "application/x-www-form-urlencoded";
      if (
        init.method !== "POST" ||
        !formEncoded ||
        form.get("ClientId") !== CLIENT_ID ||
        form.get("client_secret") !== CLIENT_SECRET
      ) {
        return jsonResponse(401, { error: "Invalid ClientId or client_secret" });
      }
      issuedTokens += 1;
      currentToken = `access-token-${issuedTokens}`;
      return jsonResponse(200, {
        ClientId: CLIENT_ID,
        Accesstoken: currentToken,
        expires_in: 3600,
      });
    }

    if (url === "https://sandbox.qikink.com/api/order/create") {
      if (
        !currentToken ||
        headers.get("ClientId") !== CLIENT_ID ||
        headers.get("Accesstoken") !== currentToken
      ) {
        return jsonResponse(401, { error: "Unauthorized" });
      }
      if (createOverride) return createOverride();

      const payload = JSON.parse(body) as Record<string, unknown>;
      if (!/^[A-Za-z0-9]{1,15}$/.test(String(payload.order_number))) {
        return jsonResponse(200, {
          error: "Invalid order number",
          status_code: "400",
        });
      }
      const address = (payload.shipping_address ?? {}) as Record<string, unknown>;
      for (const key of [
        "first_name",
        "last_name",
        "address1",
        "address2",
        "phone",
        "email",
        "city",
        "zip",
        "province",
        "country_code",
      ]) {
        if (typeof address[key] !== "string") {
          return jsonResponse(500, { error: `Undefined array key "${key}"` });
        }
      }
      const items = payload.line_items as Array<Record<string, unknown>>;
      const amountsAreStrings =
        typeof payload.total_order_value === "string" &&
        items.every(
          (item) =>
            typeof item.quantity === "string" && typeof item.price === "string",
        );
      if (!amountsAreStrings) {
        return jsonResponse(200, {
          error: "Invalid amount format",
          status_code: "400",
        });
      }

      const orderId = nextOrderId;
      nextOrderId += 1;
      return jsonResponse(200, {
        message: "Order created successfully",
        order_id: orderId,
        status_code: "200",
      });
    }

    return jsonResponse(404, { error: "Not found" });
  };

  return {
    fetch: fetchImpl,
    calls,
    count: (path: string) =>
      calls.filter((call) => call.url.endsWith(path)).length,
    /** Make Qikink forget the token it issued (simulates expiry). */
    expireToken: () => {
      currentToken = "";
    },
    /** Replace Qikink's answer to create-order; pass undefined to restore it. */
    failCreateWith: (
      respond: (() => Response | Promise<Response>) | undefined,
    ) => {
      createOverride = respond;
    },
    /** Replace Qikink's answer to the token request; pass undefined to restore it. */
    failTokenWith: (
      respond: (() => Response | Promise<Response>) | undefined,
    ) => {
      tokenOverride = respond;
    },
  };
}

export type FakeQikink = ReturnType<typeof createFakeQikink>;
