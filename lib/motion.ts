/** Logica pura del movimento: linee che si trasformano e cifre che girano. Le animazioni stanno nei componenti. */

/** Una serie di altezze ridisegnata su `n` punti alla stessa distanza, per passare da una linea a un'altra. */
export function resample(ys: number[], n: number): number[] {
  if (!ys.length || n <= 0) return [];
  if (n === 1) return [ys[ys.length - 1]];
  return Array.from({ length: n }, (_, i) => {
    const at = (i / (n - 1)) * (ys.length - 1);
    const lo = Math.floor(at);
    const hi = Math.min(ys.length - 1, lo + 1);
    return ys[lo] + (ys[hi] - ys[lo]) * (at - lo);
  });
}

/** Tra due serie lunghe uguali: `t` 0 è la prima, 1 la seconda. */
export const lerpYs = (from: number[], to: number[], t: number): number[] => to.map((y, i) => from[i] + (y - from[i]) * t);

const digits = (s: string) => [...s].filter((c) => c >= "0" && c <= "9").map(Number);

/** Per ogni cifra di `after`, da quale cifra parte il suo rullo; null se è rimasta uguale. Le posizioni contano da destra. */
export function digitRolls(before: string, after: string): (number | null)[] {
  const a = digits(before);
  const b = digits(after);
  return b.map((d, i) => {
    const j = a.length - (b.length - i);
    if (j < 0) return 0;
    return a[j] === d ? null : a[j];
  });
}

/** Il tono di un importo che cambia: `good` dice da che parte è una buona notizia. Null se al centesimo è uguale. */
export function changeTone(before: number, after: number, good: "up" | "down"): "positive" | "negative" | null {
  const d = Math.round(after * 100) - Math.round(before * 100);
  if (!d) return null;
  return d > 0 === (good === "up") ? "positive" : "negative";
}

/** In sessionStorage: le pagine già viste in questa sessione (app/first-visit.tsx). */
export const SEEN = "saldi:seen:";

/** Nello <head>, prima del primo disegno: la prima visita di una pagina nella sessione accende `<html data-fresh>`. */
export const FIRST_VISIT_BOOT = `try{var h=document.documentElement,p=location.pathname,k="${SEEN}"+p;h.dataset.page=p;if(!sessionStorage.getItem(k)){sessionStorage.setItem(k,"1");h.dataset.fresh=""}}catch(e){}`;
