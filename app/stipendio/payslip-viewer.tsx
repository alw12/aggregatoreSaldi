"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

type PdfLib = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PdfPage = Awaited<ReturnType<Awaited<ReturnType<PdfLib["getDocument"]>["promise"]>["getPage"]>>;

/** Un cedolino che si può aprire: il mese, come chiamarlo e da dove scaricare il PDF. */
export type PayslipDoc = { month: string; label: string; sub: string; url: string };

/** Il cedolino aperto sta nell'indirizzo (?cedolino=AAAA-MM): il tasto Indietro del telefono chiude il visualizzatore. */
const PARAM = "cedolino";
const ZOOMS = [1, 1.25, 1.5, 2, 3];
/** Larghezza massima della pagina a zoom 100%, sugli schermi larghi. */
const MAX_PAGE = 880;
/** Oltre questi pixel per canvas Safari su iPhone smette di disegnare. */
const MAX_CANVAS_PX = 16_000_000;

// pdf.js e i PDF già scaricati restano in memoria per tutta la visita: riaprire un mese è istantaneo
let libP: Promise<PdfLib> | null = null;
let worker: InstanceType<PdfLib["PDFWorker"]> | null = null;
const files = new Map<string, Promise<ArrayBuffer>>();

function loadLib(): Promise<PdfLib> {
  libP ??= import("pdfjs-dist/legacy/build/pdf.mjs").then(
    (lib) => {
      lib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
      return lib;
    },
    (e) => {
      libP = null;
      throw e;
    },
  );
  return libP;
}

function fetchPdf(url: string): Promise<ArrayBuffer> {
  let p = files.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(r.status === 404 ? "Il PDF di questo mese non è salvato." : `Il server ha risposto ${r.status}.`);
      return r.arrayBuffer();
    });
    p.catch(() => files.delete(url));
    files.set(url, p);
  }
  return p;
}

/** Comincia a scaricare pdf.js e il PDF prima del clic (al passaggio del mouse o al tocco). */
function warm(url: string) {
  loadLib().catch(() => {});
  fetchPdf(url).catch(() => {});
}

let pushed = false;
function hrefWith(month: string | null): string {
  const u = new URL(window.location.href);
  if (month) u.searchParams.set(PARAM, month);
  else u.searchParams.delete(PARAM);
  return u.pathname + u.search + u.hash;
}

function openPayslip(month: string) {
  window.history.pushState(null, "", hrefWith(month));
  pushed = true;
}

function closePayslip() {
  // Aperto da qui: si torna indietro, così la cronologia resta pulita. Aperto da un link: si toglie solo il mese
  if (pushed) {
    pushed = false;
    window.history.back();
  } else window.history.replaceState(null, "", hrefWith(null));
}

/** Pulsante che apre un cedolino nel visualizzatore. */
export function OpenPayslip({ month, url, className, children, label }: { month: string; url: string; className?: string; children: ReactNode; label?: string }) {
  return (
    <button
      type="button"
      className={className ?? "btn btn-ghost"}
      aria-label={label}
      onClick={() => openPayslip(month)}
      onPointerEnter={() => warm(url)}
      onFocus={() => warm(url)}
    >
      {children}
    </button>
  );
}

function Svg({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
const ICON = {
  close: "M6 6l12 12M18 6L6 18",
  prev: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  download: "M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14",
  external: "M14 4h6v6m0-6L10 14M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
};

/** Il visualizzatore: a schermo intero sopra la pagina, un mese alla volta, con frecce, zoom e scorrimento col dito. */
export function PayslipViewer({ docs }: { docs: PayslipDoc[] }) {
  const month = useSearchParams().get(PARAM);
  const idx = docs.findIndex((d) => d.month === month);
  const doc = idx >= 0 ? docs[idx] : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [dir, setDir] = useState(0);
  const [width, setWidth] = useState(0);
  // Il punto al centro dello schermo prima di uno zoom, per ritrovarlo dopo
  const anchor = useRef<{ x: number; y: number } | null>(null);
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (doc && !d.open) d.showModal();
    if (!doc) {
      pushed = false;
      if (d.open) d.close();
    }
  }, [doc]);

  // Prepara i mesi accanto: le frecce aprono subito
  useEffect(() => {
    if (idx < 0) return;
    for (const n of [docs[idx + 1], docs[idx - 1]]) if (n) warm(n.url);
  }, [idx, docs]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(0, Math.min(el.clientWidth - 32, MAX_PAGE))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const go = useCallback(
    (delta: number) => {
      const next = docs[idx + delta];
      if (idx < 0 || !next) return;
      setDir(delta);
      setZoom(1);
      window.history.replaceState(null, "", hrefWith(next.month));
      scroller.current?.scrollTo({ top: 0, left: 0 });
    },
    [docs, idx],
  );

  const zoomTo = useCallback((z: number) => {
    const el = scroller.current;
    if (el && el.scrollWidth && el.scrollHeight) {
      anchor.current = { x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight };
    }
    setZoom(Math.min(ZOOMS.at(-1)!, Math.max(1, z)));
  }, []);
  const zoomStep = (step: number) => {
    const i = ZOOMS.findIndex((z) => z >= zoom);
    zoomTo(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + step))]);
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    const a = anchor.current;
    if (!el || !a) return;
    anchor.current = null;
    el.scrollLeft = a.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = a.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowLeft") go(-1);
    else if (e.key === "ArrowRight") go(1);
    else if (e.key === "+" || e.key === "=") zoomStep(1);
    else if (e.key === "-") zoomStep(-1);
    else if (e.key === "0") zoomTo(1);
    else return;
    e.preventDefault();
  };

  return (
    <dialog
      ref={dialog}
      className="pv"
      aria-label={doc ? `Cedolino di ${doc.label}` : "Cedolino"}
      onCancel={(e) => {
        e.preventDefault();
        closePayslip();
      }}
      onKeyDown={onKey}
    >
      <header className="pv-head">
        <button type="button" className="pv-btn" onClick={closePayslip} aria-label="Chiudi" title="Chiudi (Esc)">
          <Svg d={ICON.close} />
        </button>
        <div className="pv-title" aria-live="polite">
          <span key={doc?.month} className="pv-month">{doc ? `Cedolino di ${doc.label}` : ""}</span>
          <span className="pv-sub">{doc ? `${doc.sub} · ${idx + 1} di ${docs.length}` : ""}</span>
        </div>
        <div className="pv-arrows">
          <button type="button" className="pv-btn" onClick={() => go(-1)} disabled={idx <= 0} aria-label="Mese prima" title="Mese prima (←)">
            <Svg d={ICON.prev} />
          </button>
          <button type="button" className="pv-btn" onClick={() => go(1)} disabled={idx < 0 || idx >= docs.length - 1} aria-label="Mese dopo" title="Mese dopo (→)">
            <Svg d={ICON.next} />
          </button>
        </div>
      </header>

      <div
        ref={scroller}
        className={`pv-scroll${zoom > 1 ? " is-zoomed" : ""}`}
        onTouchStart={(e) => {
          const t = e.touches[0];
          touch.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
        }}
        onTouchEnd={(e) => {
          const s = touch.current;
          const t = e.changedTouches[0];
          touch.current = null;
          if (!s || !t || zoom > 1) return;
          const dx = t.clientX - s.x;
          const dy = t.clientY - s.y;
          if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy) && Date.now() - s.t < 700) go(dx < 0 ? 1 : -1);
        }}
        onDoubleClick={() => zoomTo(zoom > 1 ? 1 : 2)}
      >
        {doc && width > 0 && <Pages key={doc.url} url={doc.url} width={width * zoom} dir={dir} />}
      </div>

      {doc && (
        <div className="pv-tools" role="toolbar" aria-label="Strumenti">
          <button type="button" className="pv-btn" onClick={() => zoomStep(-1)} disabled={zoom <= 1} aria-label="Riduci" title="Riduci (−)">
            <Svg d={ICON.minus} />
          </button>
          <button type="button" className="pv-zoom" onClick={() => zoomTo(1)} title="Adatta alla larghezza (0)">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" className="pv-btn" onClick={() => zoomStep(1)} disabled={zoom >= ZOOMS.at(-1)!} aria-label="Ingrandisci" title="Ingrandisci (+)">
            <Svg d={ICON.plus} />
          </button>
          <span className="pv-sep" aria-hidden />
          <a className="pv-btn" href={`${doc.url}&download=1`} download={`cedolino-${doc.month}.pdf`} aria-label="Scarica" title="Scarica">
            <Svg d={ICON.download} />
          </a>
          <a className="pv-btn" href={doc.url} target="_blank" rel="noopener" aria-label="Apri nel browser" title="Apri nel browser">
            <Svg d={ICON.external} />
          </a>
        </div>
      )}
    </dialog>
  );
}

type Loaded = { pages: PdfPage[]; destroy: () => void };

/** Le pagine di un PDF, larghe `width` pixel CSS. */
function Pages({ url, width, dir }: { url: string; width: number; dir: number }) {
  const [doc, setDoc] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let loaded: Loaded | null = null;
    (async () => {
      try {
        const [lib, data] = await Promise.all([loadLib(), fetchPdf(url)]);
        if (!alive) return;
        worker ??= new lib.PDFWorker();
        const task = lib.getDocument({
          // pdf.js si prende il buffer: gli si dà una copia, l'originale resta per riaprirlo
          data: new Uint8Array(data.slice(0)),
          worker,
          standardFontDataUrl: "/pdfjs/standard_fonts/",
          wasmUrl: "/pdfjs/wasm/",
        });
        loaded = { pages: [], destroy: () => void task.destroy() };
        const pdf = await task.promise;
        const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
        if (!alive) return;
        loaded = { ...loaded, pages };
        setDoc(loaded);
      } catch (e) {
        if (alive) setError(e instanceof Error && e.message ? e.message : "PDF non leggibile.");
      }
    })();
    return () => {
      alive = false;
      loaded?.destroy();
    };
  }, [url]);

  if (error) {
    return (
      <div className="pv-error">
        <p>Non riesco a mostrare questo cedolino. {error}</p>
        <a className="btn" href={url} target="_blank" rel="noopener">Apri nel browser</a>
      </div>
    );
  }
  return (
    <div className="pv-pages" style={{ "--pv-dir": dir } as CSSProperties}>
      {doc ? (
        doc.pages.map((p, i) => <PageCanvas key={i} page={p} width={width} index={i} />)
      ) : (
        <div className="pv-page" style={{ width, height: width * 1.414 }} aria-busy>
          <div className="pv-skel" />
        </div>
      )}
    </div>
  );
}

/**
 * Una pagina: disegnata a parte e copiata nel canvas solo quando è pronta, così con lo zoom
 * si vede l'immagine di prima allargata invece di un bianco.
 */
function PageCanvas({ page, width, index }: { page: PdfPage; width: number; index: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const base = page.getViewport({ scale: 1 });
  const scale = width / base.width;
  const height = base.height * scale;

  useEffect(() => {
    const el = canvas.current;
    if (!el || width <= 0) return;
    let ratio = Math.min(window.devicePixelRatio || 1, 3);
    if (width * height * ratio * ratio > MAX_CANVAS_PX) ratio = Math.sqrt(MAX_CANVAS_PX / (width * height));
    const viewport = page.getViewport({ scale: scale * ratio });
    const off = document.createElement("canvas");
    off.width = Math.floor(viewport.width);
    off.height = Math.floor(viewport.height);
    const task = page.render({ canvas: off, viewport });
    let alive = true;
    task.promise.then(
      () => {
        if (!alive) return;
        el.width = off.width;
        el.height = off.height;
        el.getContext("2d")?.drawImage(off, 0, 0);
        setDrawn(true);
      },
      () => {},
    );
    return () => {
      alive = false;
      task.cancel();
    };
  }, [page, width, height, scale]);

  return (
    <div className="pv-page" style={{ width, height, "--i": index } as CSSProperties}>
      {!drawn && <div className="pv-skel" />}
      <canvas ref={canvas} className={drawn ? "is-drawn" : undefined} aria-label={`Pagina ${index + 1}`} role="img" />
    </div>
  );
}
