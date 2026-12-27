# Still Form Studio — custom storefront starter

A custom Next.js + TypeScript storefront foundation for Still Form Studio.

## Stack

- Next.js 16 App Router (pages, plus route handlers for the order API)
- React 19 + TypeScript
- Custom CSS (no commerce theme or page-builder dependency)
- Client-side cart state with `localStorage` persistence
- Vitest for the order API's unit tests

## Run locally

Requirements: Node.js 22 (22.12 or newer) or Node.js 24. (The storefront itself runs on Node 20.9+, but the test tooling needs these versions.)

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Checkout is switched off by default. To try the order flow, copy `.env.example` to `.env.local`, set `CHECKOUT_MODE=test` in it and restart the server. This opens a **test** checkout with simulated fulfilment: nothing is charged and nothing leaves your machine. See [Order flow](#order-flow).

Checks and a production build:

```bash
npm run typecheck
npm test
npm run build
npm start
```

## What is included

- Responsive editorial-style homepage
- Brand header and responsive mobile navigation
- Brand story / manifesto sections
- Product collection with Clothing and Accessories filters
- Product detail pages (`/products/[id]`) with per-product metadata
- Size/variant selection and quantity controls on product pages
- Quick-add buttons and a working cart drawer (shared across pages)
- Cart lines keyed by product + size, with subtotal calculation
- Cart persistence in browser `localStorage`
- Related products on each product detail page
- Basic metadata and Open Graph defaults
- Checkout page (`/checkout`): contact and delivery details, cash on delivery, order summary
- Server-side order API (`POST /api/orders`, `GET /api/orders/:id`) that validates and prices every order on the server
- Order confirmation page (`/orders/[id]`)
- Qikink fulfilment adapter with a simulated mode and a sandbox mode (see [Qikink integration](#qikink-integration))

## Important: this is a storefront foundation, not a live shop yet

The four catalogue items, descriptions, photos and INR prices are sample content for the first design pass. The `metadataBase` URL in `app/layout.tsx` also uses a placeholder domain and must be changed to your actual domain before launch. Replace them with approved Qikink products, mockups, variants and your final retail prices before publishing. The photos are remotely hosted Unsplash images and should be replaced with your own product mockups for a real launch.

The following are sample values too, chosen only so the order flow has something to work with. Decide the real ones before launch:

- delivery charge of ₹79, free on orders of ₹1,499 or more (`lib/pricing.ts`);
- prices treated as tax-inclusive (`lib/pricing.ts`, and the "Prices include all taxes" line at checkout);
- at most 10 of one item (a product in one size) and 20 different items per order (`lib/pricing.ts`);
- the contact address `hello@stillformstudio.in` (`lib/site.ts`).

**The storefront cannot take live orders.** Out of the box, checkout is closed: the checkout page says ordering isn't open and the order API refuses every request. `CHECKOUT_MODE=test` opens a test checkout whose pages say clearly that orders are not real. There is deliberately no setting that enables live orders (`CHECKOUT_MODE=live` keeps checkout closed), because these are still missing:

- a payment gateway (only cash on delivery exists, with no verification of the customer);
- a database (orders are kept in memory and lost when the server restarts);
- customer accounts, order emails or any other customer notification, and any way for you to list orders;
- a Qikink integration that has been verified against Qikink;
- final shipping and tax rules, and legal pages.

Do not accept live orders until those pieces are implemented and tested.

## Order flow

### Modes

Set these in `.env.local` (server-only; see [Environment variables](#environment-variables)).

| `CHECKOUT_MODE` | `QIKINK_MODE` | What happens |
| --- | --- | --- |
| unset or `disabled` | any | **Default.** Checkout is closed. |
| `test` | unset or `mock` | Test checkout. Fulfilment is simulated; no request leaves the server. |
| `test` | `sandbox` | Test checkout. Orders are sent to Qikink's sandbox API. Needs credentials and SKU mappings. |
| `live`, or anything else | any | Not supported. Checkout stays closed and the reason is logged. |

`QIKINK_MODE=sandbox` without both credentials, `QIKINK_MODE=live` or an unrecognised value also closes checkout. In development (`npm run dev`) the closed checkout page shows the reason; in production it never does.

### What happens when an order is placed

1. The checkout form sends the bag (product id, size, quantity), contact details, the delivery address and the payment method. It sends **no prices**.
2. The server validates everything with the same rules the form uses (`lib/order-schema.ts`), looks the prices up in the catalogue and works out delivery (`lib/pricing.ts`). Anything else in the request is ignored.
3. The order is recorded and submitted for fulfilment (`lib/server/qikink.ts`).
4. The server returns the order and a private access token. The browser moves to `/orders/<order number>#<token>`. The token is required to read the order back, because an order contains a name, phone number and address. It is kept in the part of the URL that browsers never send to a server. The order record holds only a hash of it; the token itself is kept for 24 hours with the checkout attempt, so that a repeated attempt can be given the same one.

### API

`POST /api/orders`

- Headers: `Content-Type: application/json` and `Idempotency-Key` (16–128 letters, digits, `-` or `_`; a random value per checkout attempt).
- Body (at most 16 KB):

  ```json
  {
    "items": [{ "productId": "sf-heavyweight-tee", "size": "M", "quantity": 1 }],
    "customer": { "name": "Asha Rao", "email": "asha@example.com", "phone": "9876543210" },
    "shippingAddress": {
      "line1": "12 Lake View Road",
      "line2": "",
      "city": "Bengaluru",
      "state": "Karnataka",
      "pincode": "560001"
    },
    "paymentMethod": "cod"
  }
  ```

- `201` with `{ "order": { … }, "accessToken": "…" }` for a new order; `200` with the same body if a finished attempt is sent again.

`GET /api/orders/:id`

- Header: `Authorization: Bearer <accessToken>`. The token is not accepted in the URL.
- `200` with `{ "order": { … } }`. An unknown order and a wrong token both give the same `404`.

Errors have the form `{ "error": { "code": "…", "message": "…" } }`:

| Status | `code` | Meaning |
| --- | --- | --- |
| 400 | `invalid_idempotency_key` | The `Idempotency-Key` header is missing or malformed. |
| 400 | `invalid_json` | The body is not valid JSON. |
| 404 | `order_not_found` | No such order, or the access token is wrong. |
| 409 | `order_in_progress` | The same attempt is still being processed. |
| 413 | `payload_too_large` | The body is over 16 KB. |
| 415 | `unsupported_media_type` | The body is not `application/json`. |
| 422 | `validation_failed` | Some details are wrong. `fieldErrors` and `itemErrors` say which. |
| 422 | `idempotency_key_reused` | The key was already used for a different order. |
| 429 | `rate_limited` | Too many requests. `Retry-After` says when to try again. |
| 500 | `internal_error` | Unexpected failure. The request ordered nothing. |
| 502 | `order_not_placed` | Fulfilment definitely rejected the order. Safe to try again. |
| 502 | `order_unconfirmed` | Fulfilment may or may not have the order. Includes `orderId`; do not order again. |
| 503 | `checkout_disabled` | Checkout is closed. |

### Protection against duplicate orders

A print-on-demand order that is sent twice is made and shipped twice, so the order service (`lib/server/orders.ts`) is built around never doing that:

- Repeating a finished attempt (a double click, or a retry after a dropped connection) returns the original order.
- If fulfilment definitely rejected an order, a retry resubmits the same order, under the same order number.
- If the outcome is unknown (for example, the request to Qikink timed out), the order is **never** resubmitted automatically. The customer is asked not to order again and given a reference, and the server log says which order to look up in the Qikink dashboard.

### Known limits

- **Orders live in memory** (`lib/server/order-store.ts`). They disappear when the server restarts and are not shared between server instances, so this does not work on serverless or multi-instance hosting. The store is written to be replaced by a database.
- **You cannot list orders.** An order can only be viewed through its confirmation link. Fulfilment failures are written to the server log.
- **Rate limiting is basic** (`lib/server/rate-limit.ts`): 10 requests per minute per client address and 20 valid orders per minute overall, counted in memory. The client address comes from the `X-Forwarded-For` header, which is only trustworthy behind a proxy you control.
- **Cash on delivery only, unverified.** Anyone can place a cash-on-delivery order with someone else's phone number. Add verification (for example an OTP) before taking real orders.
- **No status updates.** Nothing reads tracking or status changes back from Qikink yet.

## Qikink integration

**Status: built, but not verified with Qikink.** The original note still applies: confirm the exact API credentials, endpoint contract, fulfilment fields and COD workflow with Qikink.

`lib/server/qikink.ts` implements Qikink's token and create-order calls for the **sandbox only**. The request and response formats in it were assembled from publicly available write-ups and open-source projects that integrate with Qikink, not from Qikink, and the code has never been run against Qikink (that needs your account's sandbox credentials). Its tests run against a stand-in (`tests/fake-qikink.ts`) that behaves the way those write-ups describe. That shows the code does what the write-ups say. It does not show that the write-ups are right.

The code never contacts Qikink's live API.

To take it further:

1. Ask Qikink for Custom API sandbox credentials and their current API documentation. Several community projects point to https://documenter.getpostman.com/view/26157218/2sB3QKqpma as Qikink's documentation; we have not been able to check that link.
2. Compare the contract described at the top of `lib/server/qikink.ts` with that documentation, and correct the code where they differ.
3. Fill in `lib/server/qikink-catalogue.ts`. It maps each storefront product and size to a Qikink SKU (and, for blank garments, the design to print). **It ships empty**, because the sample catalogue has no real Qikink products behind it. Until an item is mapped, sandbox orders containing it are refused before anything is sent.
4. Set `CHECKOUT_MODE=test`, `QIKINK_MODE=sandbox`, `QIKINK_CLIENT_ID` and `QIKINK_CLIENT_SECRET` in `.env.local`.
5. Place one test order and check it in the Qikink sandbox dashboard: items, sizes, quantities, address and the amount to collect.
6. Confirm with Qikink:
   - the cash-on-delivery workflow and its charges, and whether the amount to collect should include the delivery charge (the code sends the full order total);
   - that sandbox orders are never produced, shipped or billed;
   - the rate limits that apply to your account;
   - how order status and tracking are reported back, and how an order is cancelled.

Live orders need all of the above, plus milestones 4 and 5 below.

## Environment variables

Copy `.env.example` to `.env.local`. Keep all secrets on the server: never prefix them with `NEXT_PUBLIC_` and never import them in client code. Do not commit `.env.local`.

| Variable | Used for |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Public site URL for metadata and Open Graph tags. |
| `CHECKOUT_MODE` | `disabled` (default) or `test`. See [Modes](#modes). |
| `QIKINK_MODE` | `mock` (default) or `sandbox`. Only used when checkout is open. |
| `QIKINK_CLIENT_ID`, `QIKINK_CLIENT_SECRET` | Qikink **sandbox** credentials. Only used by `QIKINK_MODE=sandbox`. |

Every module with code in `lib/server/` imports `server-only`, so the build fails if one is ever imported into browser code.

## Tests

`npm test` runs the unit tests in `tests/`. They cover pricing, validation, the checkout switch, rate limiting, the order service (including the duplicate-order protection), the Qikink adapter against the stand-in, and both API routes.

There are no browser tests in the repository yet, and nothing here tests against Qikink itself. Both belong to milestone 6.

## Project structure

```text
app/
  globals.css
  layout.tsx
  page.tsx
  products/[id]/page.tsx       # product detail route
  checkout/page.tsx            # checkout (decides per request whether it is open)
  orders/[id]/page.tsx         # order confirmation
  api/orders/route.ts          # POST /api/orders
  api/orders/[id]/route.ts     # GET /api/orders/:id
components/
  cart-drawer.tsx              # shared cart drawer
  cart-provider.tsx            # cart state (context + localStorage)
  checkout-form.tsx            # checkout form and order summary
  icons.tsx                    # shared SVG icons
  order-confirmation.tsx       # loads and shows a placed order
  product-purchase.tsx         # size / quantity / add-to-bag panel
  site-footer.tsx
  site-header.tsx              # announcement bar, nav, bag button
  storefront.tsx               # homepage
  test-mode-notice.tsx         # "Test mode" banner
lib/
  format.ts                    # price formatting (en-IN / INR)
  order-schema.ts              # order request types + validation (browser and server)
  pricing.ts                   # delivery charge, order limits, totals (browser and server)
  products.ts                  # catalogue data + helpers
  site.ts                      # contact address
  server/                      # server-only code
    checkout-config.ts         # reads CHECKOUT_MODE / QIKINK_MODE
    order-store.ts             # temporary in-memory order store
    order-types.ts             # internal order model
    orders.ts                  # order service: pricing, duplicate protection
    qikink-catalogue.ts        # storefront product -> Qikink SKU mapping (empty)
    qikink.ts                  # Qikink adapter (mock + sandbox)
    rate-limit.ts              # in-memory rate limiter
tests/                         # unit tests (Vitest)
.env.example
next.config.ts
package.json
vitest.config.mts
```

## Suggested next milestones

1. Finalise the Qikink product catalogue, mockups, sizes, colours, selling prices and shipping policy.
2. ~~Add product detail routes and variant/size selection.~~ Done — see `app/products/[id]`, `components/product-purchase.tsx` and the shared cart in `components/cart-provider.tsx`.
3. Build the server-side order API and connect Qikink's supported custom API flow. Keep credentials server-only; never add them to `NEXT_PUBLIC_*` variables or browser code. **Partly done:** the order API, checkout and confirmation pages work in test mode. The Qikink connection is written for the sandbox but still has to be verified with Qikink — see [Qikink integration](#qikink-integration).
4. Integrate an India-ready payment gateway and verify payment status server-side before creating a fulfilment order.
5. Add persistent orders, inventory/availability checks, customer notifications, legal pages and analytics.
6. Test end-to-end prepaid and COD orders with sample fulfilment before going live.
