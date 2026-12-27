import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import OrderConfirmation from "@/components/order-confirmation";
import { ORDER_ID_PATTERN } from "@/lib/order-schema";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
};

type OrderPageProps = {
  params: Promise<{ id: string }>;
};

export default async function OrderPage({ params }: OrderPageProps) {
  const { id } = await params;

  if (!ORDER_ID_PATTERN.test(id)) {
    notFound();
  }

  // The order itself is loaded in the browser: reading it needs the private
  // access token, which lives in the URL fragment and never reaches the server
  // as part of a page request.
  return (
    <main className="product-page checkout-page order-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Your order</span>
      </nav>
      <OrderConfirmation orderId={id} />
    </main>
  );
}
