import { inflateSync } from "node:zlib";

/** Un pezzo di testo del PDF con la sua posizione (punti, origine in basso a sinistra) e la pagina (da 1), se si sa. */
export type TextItem = { x: number; y: number; text: string; page?: number };

const ESC: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" };
const unescape = (s: string) => s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c: string) => ESC[c] ?? String.fromCharCode(parseInt(c, 8)));
const hexBytes = (h: string) => {
  const t = h.replace(/\s+/g, "");
  return Buffer.from(t.length % 2 ? `${t}0` : t, "hex").toString("latin1");
};

/** Come leggere i codici di un font: a 1 o 2 byte, con la mappa ToUnicode se c'è. */
type Font = { twoByte: boolean; map: Map<number, string> | null };

/** Mappa ToUnicode (bfchar e bfrange, anche nella forma con l'elenco). */
function parseCMap(t: string): Map<number, string> {
  const map = new Map<number, string>();
  const utf16 = (h: string) => Buffer.from(h, "hex").swap16().toString("utf16le");
  for (const blk of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, a, b] of blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) map.set(parseInt(a, 16), utf16(b));
  for (const blk of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const [, a, b, dst, list] of blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16);
      if (hi - lo > 0xffff) continue;
      if (dst !== undefined) {
        const base = parseInt(dst, 16);
        for (let c = lo; c <= hi; c++) map.set(c, String.fromCodePoint(base + c - lo));
      } else {
        const each = [...(list ?? "").matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => utf16(x[1]));
        each.forEach((u, i) => map.set(lo + i, u));
      }
    }
  return map;
}

/**
 * Testo di un PDF generato da software, senza librerie: legge pagine, flussi (anche compressi Flate) e
 * moduli (XObject), gli operatori Tf/Tm/Td/Tj/TJ e le mappe ToUnicode dei font, anche CID a 2 byte
 * (Identity-H). Basta per cedolini ed estratti conto; non per PDF scansionati.
 */
export function pdfTextItems(pdf: Uint8Array): TextItem[] {
  const buf = Buffer.from(pdf);
  const raw = buf.toString("latin1");
  if (!raw.startsWith("%PDF")) throw new Error("Il file non è un PDF");

  // Oggetti: dizionario e, se c'è, inizio e fine del flusso
  const objs = new Map<number, { dict: string; start: number; end: number }>();
  for (const m of raw.matchAll(/(\d+)\s+\d+\s+obj\b/g)) {
    const from = m.index + m[0].length;
    const close = raw.indexOf("endobj", from);
    const body = raw.slice(from, close < 0 ? undefined : close);
    const st = /stream\r?\n/.exec(body);
    if (st) {
      const start = from + st.index + st[0].length;
      objs.set(Number(m[1]), { dict: body.slice(0, st.index), start, end: raw.indexOf("endstream", start) });
    } else objs.set(Number(m[1]), { dict: body, start: -1, end: -1 });
  }
  const streamOf = (n: number): string | null => {
    const o = objs.get(n);
    if (!o || o.start < 0 || o.end < 0) return null;
    let data: Buffer = buf.subarray(o.start, o.end);
    if (/\/FlateDecode/.test(o.dict)) {
      try {
        data = inflateSync(data);
      } catch {
        return null; // immagini o flussi non testuali
      }
    }
    return data.toString("latin1");
  };
  const deref = (s: string) => {
    const r = s.trim().match(/^(\d+)\s+\d+\s+R/);
    return r ? objs.get(Number(r[1]))?.dict ?? "" : s;
  };
  /** Il dizionario dopo `/key`: inline (con i << >> annidati) o per riferimento. */
  const sub = (dict: string, key: string): string | null => {
    const i = dict.search(new RegExp(`/${key}(?![A-Za-z])`));
    if (i < 0) return null;
    const rest = dict.slice(i + key.length + 1).trimStart();
    if (!rest.startsWith("<<")) return deref(rest);
    let depth = 0;
    for (let j = 0; j < rest.length - 1; j++) {
      if (rest.startsWith("<<", j)) {
        depth++;
        j++;
      } else if (rest.startsWith(">>", j)) {
        depth--;
        if (depth === 0) return rest.slice(2, j);
        j++;
      }
    }
    return rest;
  };
  const refs = (dict: string | null) => new Map([...(dict ?? "").matchAll(/\/([^\s/<>[\]()]+)\s*(\d+)\s+\d+\s+R/g)].map((m) => [m[1], Number(m[2])]));

  const fonts = new Map<number, Font>();
  const fontOf = (n: number): Font => {
    let f = fonts.get(n);
    if (!f) {
      const d = objs.get(n)?.dict ?? "";
      const tu = d.match(/\/ToUnicode\s*(\d+)\s+\d+\s+R/);
      const cmap = tu ? streamOf(Number(tu[1])) : null;
      f = { twoByte: /\/Subtype\s*\/Type0/.test(d), map: cmap ? parseCMap(cmap) : null };
      fonts.set(n, f);
    }
    return f;
  };
  const decode = (bytes: string, font: Font | null) => {
    if (!font) return bytes;
    if (font.twoByte) {
      let out = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) out += font.map?.get((bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1)) ?? "";
      return out;
    }
    if (!font.map) return bytes;
    let out = "";
    for (const ch of bytes) out += font.map.get(ch.charCodeAt(0)) ?? ch;
    return out;
  };

  const items: TextItem[] = [];
  const read = (content: string, fontRefs: Map<string, number>, page: number | undefined) => {
    if (!content.includes("BT")) return;
    for (const block of content.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
      let x = 0, y = 0, lineX = 0, lineY = 0, text = "";
      let font: Font | null = null;
      const flush = () => {
        if (text.trim()) items.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, text: text.trim(), ...(page ? { page } : {}) });
        text = "";
      };
      const ops = /\/([^\s/<>[\]()]+)\s+-?[\d.]+\s+Tf|(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm|(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]|\(((?:\\.|[^\\)])*)\)\s*Tj|<([0-9A-Fa-f\s]*)>\s*Tj|\[((?:\\.|[^\]])*)\]\s*TJ/g;
      for (const op of block[1].matchAll(ops)) {
        if (op[1] !== undefined) {
          const ref = fontRefs.get(op[1]);
          font = ref !== undefined ? fontOf(ref) : null;
        } else if (op[2] !== undefined) {
          flush();
          x = lineX = Number(op[6]);
          y = lineY = Number(op[7]);
        } else if (op[8] !== undefined) {
          flush();
          lineX += Number(op[8]);
          lineY += Number(op[9]);
          x = lineX;
          y = lineY;
        } else if (op[10] !== undefined) {
          text += decode(unescape(op[10]), font);
        } else if (op[11] !== undefined) {
          text += decode(hexBytes(op[11]), font);
        } else if (op[12] !== undefined) {
          for (const part of op[12].matchAll(/\(((?:\\.|[^\\)])*)\)|<([0-9A-Fa-f\s]*)>/g)) text += decode(part[1] !== undefined ? unescape(part[1]) : hexBytes(part[2]), font);
        }
      }
      flush();
    }
  };

  // Le pagine in ordine (albero /Pages), con i loro font e i moduli che disegnano
  const pages: number[] = [];
  const walk = (n: number, depth = 0) => {
    const d = objs.get(n)?.dict ?? "";
    if (depth > 20) return;
    if (/\/Type\s*\/Pages\b/.test(d)) for (const k of (d.match(/\/Kids\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/(\d+)\s+\d+\s+R/g)) walk(Number(k[1]), depth + 1);
    else if (/\/Type\s*\/Page\b/.test(d)) pages.push(n);
  };
  const roots = [...objs.entries()].filter(([, o]) => /\/Type\s*\/Pages\b/.test(o.dict) && !/\/Parent\b/.test(o.dict));
  for (const [n] of roots) walk(n);

  if (!pages.length) {
    // Senza albero delle pagine: tutti i flussi, codifica a 1 byte
    for (const n of objs.keys()) {
      const c = streamOf(n);
      if (c) read(c, new Map(), undefined);
    }
    return items;
  }
  const seen = new Set<number>();
  const drawForms = (resources: string | null, content: string, page: number, depth: number) => {
    if (depth > 5) return;
    const xobjs = refs(resources ? sub(resources, "XObject") : null);
    for (const m of content.matchAll(/\/([^\s/<>[\]()]+)\s+Do\b/g)) {
      const n = xobjs.get(m[1]);
      if (n === undefined || seen.has(n) || !/\/Subtype\s*\/Form/.test(objs.get(n)?.dict ?? "")) continue;
      seen.add(n);
      const c = streamOf(n);
      if (!c) continue;
      const res = sub(objs.get(n)!.dict, "Resources") ?? resources;
      read(c, refs(res ? sub(res, "Font") : null), page);
      drawForms(res, c, page, depth + 1);
      seen.delete(n);
    }
  };
  pages.forEach((n, i) => {
    const d = objs.get(n)!.dict;
    const resources = sub(d, "Resources");
    const fontRefs = refs(resources ? sub(resources, "Font") : null);
    const c = d.match(/\/Contents\s*(?:\[([^\]]*)\]|(\d+)\s+\d+\s+R)/);
    const parts = c ? [...(c[1] ?? `${c[2]} 0 R`).matchAll(/(\d+)\s+\d+\s+R/g)].map((r) => Number(r[1])) : [];
    const content = parts.map((p) => streamOf(p) ?? "").join("\n");
    read(content, fontRefs, i + 1);
    drawForms(resources, content, i + 1, 0);
  });
  return items;
}
