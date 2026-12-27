# Still Form Studio — custom storefront starter

A custom Next.js + TypeScript storefront foundation for Still Form Studio.

## Stack

- Next.js 16 App Router
- React 19 + TypeScript
- Custom CSS (no commerce theme or page-builder dependency)
- Client-side cart state with `localStorage` persistence

## Run locally

Requirements: Node.js 20.9 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

For a production build:

```bash
npm run typecheck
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

## Important: this is a storefront foundation, not a live shop yet

The four catalogue items, descriptions, photos and INR prices are sample content for the first design pass. The `metadataBase` URL in `app/layout.tsx` also uses a placeholder domain and must be changed to your actual domain before launch. Replace them with approved Qikink products, mockups, variants and your final retail prices before publishing. The photos are remotely hosted Unsplash images and should be replaced with your own product mockups for a real launch.

Checkout is deliberately disabled. No payment gateway, order database, customer account, shipping/tax calculation, email service or Qikink order submission is connected yet. Do not accept live orders until those pieces are implemented and tested.

## Suggested next milestones

1. Finalise the Qikink product catalogue, mockups, sizes, colours, selling prices and shipping policy.
2. ~~Add product detail routes and variant/size selection.~~ Done — see `app/products/[id]`, `components/product-purchase.tsx` and the shared cart in `components/cart-provider.tsx`.
3. Build the server-side order API and connect Qikink's supported custom API flow. Keep credentials server-only; never add them to `NEXT_PUBLIC_*` variables or browser code.
4. Integrate an India-ready payment gateway and verify payment status server-side before creating a fulfilment order.
5. Add persistent orders, inventory/availability checks, customer notifications, legal pages and analytics.
6. Test end-to-end prepaid and COD orders with sample fulfilment before going live.

## Qikink integration note

Qikink's public getting-started guidance says custom websites can use its Open API options. It also says product mockups can be generated and added manually to custom websites. Confirm the exact API credentials, endpoint contract, fulfilment fields and COD workflow with Qikink before implementing the production adapter.

## Environment variables

Copy `.env.example` to `.env.local` when the server integration is implemented. Keep all secrets on the server. Do not commit `.env.local`.

## Project structure

```text
app/
  globals.css
  layout.tsx
  page.tsx
  products/[id]/page.tsx   # product detail route
components/
  cart-drawer.tsx          # shared cart drawer
  cart-provider.tsx        # cart state (context + localStorage)
  icons.tsx                # shared SVG icons
  product-purchase.tsx     # size / quantity / add-to-bag panel
  site-footer.tsx
  site-header.tsx          # announcement bar, nav, bag button
  storefront.tsx           # homepage
lib/
  format.ts                # price formatting (en-IN / INR)
  products.ts              # catalogue data + helpers
.env.example
next.config.ts
package.json
```
