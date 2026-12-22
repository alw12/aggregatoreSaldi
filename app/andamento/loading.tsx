import { PageSkeleton } from "@/app/skeleton";

/** Mostrato subito mentre il server legge i dati: la forma della pagina, con il menu già acceso. */
export default function Loading() {
  return <PageSkeleton current="/andamento" blocks={["pills", "hero", "tiles3", "list", "chart"]} />;
}
