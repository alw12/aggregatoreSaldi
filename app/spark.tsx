/** Linea minima di un conto (es. l'ultimo mese, un punto al giorno). Solo decorativa: l'importo è scritto accanto. */
export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="spark spark-empty" aria-hidden />;
  const W = 72;
  const H = 22;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * W).toFixed(1)},${(H - 2 - ((v - lo) / span) * (H - 4)).toFixed(1)}`).join("");
  return (
    <svg className="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      <path d={d} pathLength={1} />
    </svg>
  );
}
