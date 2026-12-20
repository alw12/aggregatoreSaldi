import { NextResponse, type NextRequest } from "next/server";
import { cleanProfile, parsePhotoDataUrl } from "@/lib/profile";
import { getProfile, saveProfile } from "@/lib/profile-store";

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/profilo", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** Profilo: nome, cognome, lavoro e foto (solo il proprietario: il bot non fa POST). */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const before = await getProfile();
  const profile = cleanProfile(
    { firstName: form.get("firstName"), lastName: form.get("lastName"), job: form.get("job") },
    before?.photoAt ?? null,
  );

  let photo: { data: string } | null | undefined;
  if (form.get("removePhoto") === "on") photo = null;
  else if (String(form.get("photo") ?? "")) {
    const parsed = parsePhotoDataUrl(form.get("photo"));
    if (!parsed.ok) return back(request, { error: parsed.error });
    photo = { data: parsed.data };
  }

  try {
    await saveProfile(profile, photo);
  } catch (e) {
    return back(request, { error: e instanceof Error ? e.message.slice(0, 200) : "Salvataggio non riuscito" });
  }
  return back(request, { saved: "1" });
}
