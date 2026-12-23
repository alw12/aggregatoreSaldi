import { feedIcs, getFeed, sameToken } from "@/lib/ics-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Il calendario delle scadenze per Google e Apple: niente login, l'indirizzo stesso è la chiave. */
export async function GET(_: Request, { params }: RouteContext<"/api/calendar/[token]">) {
  const token = (await params).token.replace(/\.ics$/, "");
  const feed = await getFeed();
  if (!feed || !sameToken(token, feed.token)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(await feedIcs(feed), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="saldi.ics"', "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}
