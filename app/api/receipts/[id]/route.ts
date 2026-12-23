import { receiptPhoto } from "@/lib/receipt-store";

export const dynamic = "force-dynamic";

/** La foto di uno scontrino, dietro il login. Con ?v=<data> il browser la tiene: cambia indirizzo se la foto cambia. */
export async function GET(_: Request, { params }: RouteContext<"/api/receipts/[id]">) {
  const photo = await receiptPhoto((await params).id);
  if (!photo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(photo), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}
