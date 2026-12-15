import { NextResponse, type NextRequest } from "next/server";
import { getPayslipPdf } from "@/lib/payslip-store";
import { PAYSLIP_ID_RE } from "@/lib/payslip";

/**
 * Il PDF di un cedolino, per il visualizzatore della pagina Stipendio (o da scaricare con ?download=1).
 * L'indirizzo porta ?v=<caricato il>: lo stesso indirizzo è sempre lo stesso file, quindi il browser lo tiene in cache.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/payslip/pdf/[month]">) {
  // Il mese, o il mese con -13/-14 per tredicesima e quattordicesima (payslipId)
  const { month } = await ctx.params;
  if (!PAYSLIP_ID_RE.test(month)) return NextResponse.json({ error: "mese non valido" }, { status: 400 });
  const pdf = await getPayslipPdf(month);
  if (!pdf) return NextResponse.json({ error: "PDF non salvato per questo mese" }, { status: 404 });
  const download = request.nextUrl.searchParams.has("download");
  const versioned = request.nextUrl.searchParams.has("v");
  return new NextResponse(new Blob([pdf as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="cedolino-${month}.pdf"`,
      "Cache-Control": versioned ? "private, max-age=31536000, immutable" : "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
