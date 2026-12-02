import "server-only";
import QRCode from "qrcode";

/** QR code come immagine PNG (data URL): si mostra e si può salvare per caricarlo nell'app della banca. */
export async function qrDataUrl(text: string): Promise<string> {
  // Correzione d'errore M come chiede lo standard EPC; nero su bianco, leggibile anche col tema scuro
  return QRCode.toDataURL(text, { errorCorrectionLevel: "M", margin: 2, width: 480, color: { dark: "#000000", light: "#ffffff" } });
}
