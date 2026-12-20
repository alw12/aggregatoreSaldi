import { NextResponse } from "next/server";
import { getPhoto } from "@/lib/profile-store";

export const dynamic = "force-dynamic";

/** La foto del profilo. Con ?v=<data della foto> il browser la tiene: cambia indirizzo quando cambia la foto. */
export async function GET() {
  const photo = await getPhoto();
  if (!photo) return new NextResponse(null, { status: 404 });
  return new NextResponse(Buffer.from(photo.data, "base64"), {
    headers: {
      "content-type": photo.mime,
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
