// Copia in public/pdfjs i file che pdf.js scarica a parte (worker, font standard, wasm),
// presi dalla stessa versione installata: così il visualizzatore dei cedolini non va mai fuori passo.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "pdfjs-dist");
const out = join(root, "public", "pdfjs");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(src, "legacy", "build", "pdf.worker.min.mjs"), join(out, "pdf.worker.min.mjs"));
cpSync(join(src, "standard_fonts"), join(out, "standard_fonts"), { recursive: true });
cpSync(join(src, "wasm"), join(out, "wasm"), { recursive: true });
