import type { Metadata } from "next";
import type { ReactNode } from "react";
import CartDrawer from "@/components/cart-drawer";
import { CartProvider } from "@/components/cart-provider";
import SiteFooter from "@/components/site-footer";
import SiteHeader from "@/components/site-header";
import "./globals.css";

// Set NEXT_PUBLIC_SITE_URL to the production domain before launch.
// The placeholder keeps local development and previews working.
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://stillformstudio.example";

export const metadata: Metadata = {
  title: {
    default: "Still Form Studio — A quieter kind of statement",
    template: "%s | Still Form Studio",
  },
  description:
    "Considered everyday clothing and lifestyle accessories. Discover the first collection from Still Form Studio.",
  metadataBase: new URL(siteUrl),
  openGraph: {
    title: "Still Form Studio",
    description: "A quieter kind of statement.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en-IN">
      <body>
        <CartProvider>
          <SiteHeader />
          {children}
          <SiteFooter />
          <CartDrawer />
        </CartProvider>
      </body>
    </html>
  );
}
