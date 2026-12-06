import { inflateSync } from "node:zlib";

/** Un pezzo di testo del PDF con la sua posizione (punti, origine in basso a sinistra). */
export type TextItem = { x: number; y: number; text: string };

const ESC: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" };
const unescape = (s: string) => s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c: string) => ESC[c] ?? String.fromCharCode(parseInt(c, 8)));

/**
 * Testo di un PDF semplice, senza librerie: legge i flussi (anche compressi Flate) e gli operatori
 * Tm/Td/Tj/TJ. Basta per i PDF generati da software (cedolini, estratti conto) con font standard e
 * codifica WinAnsi; non per PDF scansionati o con font incorporati a codifica personalizzata.
 */
export function pdfTextItems(pdf: Uint8Array): TextItem[] {
  const buf = Buffer.from(pdf);
  const raw = buf.toString("latin1");
  if (!raw.startsWith("%PDF")) throw new Error("Il file non è un PDF");
  const items: TextItem[] = [];
  const stream = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = stream.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    const dict = raw.slice(Math.max(0, m.index - 400), m.index);
    let data: Buffer = buf.subarray(start, end);
    if (/\/FlateDecode/.test(dict.slice(dict.lastIndexOf("<<")))) {
      try {
        data = inflateSync(data);
      } catch {
        continue; // immagini o flussi non testuali
      }
    }
    const content = data.toString("latin1");
    if (!content.includes("BT")) continue;
    for (const block of content.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
      let x = 0, y = 0, lineX = 0, lineY = 0, text = "";
      const flush = () => {
        if (text.trim()) items.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, text: text.trim() });
        text = "";
      };
      const ops = /(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm|(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]|\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:\\.|[^\]])*)\]\s*TJ/g;
      for (const op of block[1].matchAll(ops)) {
        if (op[1] !== undefined) {
          flush();
          x = lineX = Number(op[5]);
          y = lineY = Number(op[6]);
        } else if (op[7] !== undefined) {
          flush();
          lineX += Number(op[7]);
          lineY += Number(op[8]);
          x = lineX;
          y = lineY;
        } else if (op[9] !== undefined) {
          text += unescape(op[9]);
        } else if (op[10] !== undefined) {
          for (const part of op[10].matchAll(/\(((?:\\.|[^\\)])*)\)/g)) text += unescape(part[1]);
        }
      }
      flush();
    }
  }
  return items;
}
