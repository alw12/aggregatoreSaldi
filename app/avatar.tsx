import type { CSSProperties } from "react";

/** Le iniziali della controparte: "Ristorante Da Mario" → "RD", "Amazon" → "AM". */
export function initials(party: string): string {
  const words = party.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "·";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * Il tondo con le iniziali davanti a un movimento, come nelle app delle banche. Il colore è quello della
 * categoria (gli stessi dei grafici), verde per le entrate, neutro per giroconti e investimenti. Decorativo:
 * nome e importo sono scritti accanto.
 */
export function TxAvatar({ party, color }: { party: string; color: string }) {
  return (
    <span className="tx-avatar" style={{ "--av": color } as CSSProperties} aria-hidden>
      {initials(party)}
    </span>
  );
}

/** Il colore dell'avatar di un movimento: entrate in verde, uscite nel colore della loro categoria. */
export function avatarColor(kind: string, amount: number, catColor?: number): string {
  if (amount > 0 && kind !== "internal") return "var(--positive)";
  if (kind === "internal" || kind === "invest") return "var(--muted)";
  return catColor !== undefined ? `var(--c${catColor})` : "var(--accent)";
}
