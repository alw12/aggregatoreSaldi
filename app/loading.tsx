import { PageSkeleton } from "./skeleton";

/** Mostrato subito mentre il server legge i dati: la forma della pagina, con il menu già acceso. */
export default function Loading() {
  return <PageSkeleton current="/" title={false} blocks={["hero", "quick", "tiles2", "bars", "chart", "groups"]} />;
}
