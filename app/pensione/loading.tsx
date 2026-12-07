import { PageSkeleton } from "@/app/skeleton";

/** Mostrato subito mentre il server legge i dati: la forma della pagina, con il menu già acceso. */
export default function Loading() {
  return <PageSkeleton current="/pensione" blocks={["list", "chart", "form"]} />;
}
