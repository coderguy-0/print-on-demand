import { getOrderForViewer, toPublicOrder } from "@/lib/server/orders";

// ---------------------------------------------------------------------------
// GET /api/orders/:id — read back an order.
//
// Orders contain a name, phone number and address, so an order number alone
// is not enough to read one: the caller must also present the private access
// token returned when the order was placed, as `Authorization: Bearer <token>`.
// The token is only accepted in that header — never in the URL — so it stays
// out of server logs, browser history and Referer headers.
//
// A wrong token and an unknown order both return the same 404.
// ---------------------------------------------------------------------------

function readAccessToken(request: Request): string | null {
  const authorization = request.headers.get("authorization") ?? "";
  return /^Bearer\s+(\S+)$/i.exec(authorization)?.[1] ?? null;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const order = await getOrderForViewer(id, readAccessToken(request));

  const headers = { "Cache-Control": "no-store" };

  if (!order) {
    return Response.json(
      { error: { code: "order_not_found", message: "Order not found." } },
      { status: 404, headers },
    );
  }

  return Response.json({ order: toPublicOrder(order) }, { headers });
}
