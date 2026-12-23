import { NextResponse, type NextRequest } from "next/server";
import { getFeed, newFeed, saveFeed } from "@/lib/ics-store";

/** Indirizzo del calendario: `on` lo crea, `amounts` mostra o toglie gli importi, `renew` lo cambia, `off` lo spegne. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = form.get("action");
  const amounts = form.get("amounts") === "on";
  const feed = await getFeed();
  if (action === "off") await saveFeed(null);
  else if (action === "amounts" && feed) await saveFeed({ ...feed, amounts });
  else if (action === "renew" || (action === "on" && !feed)) await saveFeed(newFeed(action === "renew" ? (feed?.amounts ?? false) : amounts));
  const url = new URL("/scadenze", request.url);
  url.searchParams.set("calendario", "1");
  url.hash = "calendario";
  return NextResponse.redirect(url, 303);
}
