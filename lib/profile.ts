/** Chi è l'utente: nome, cognome, lavoro e foto del profilo. */
export type Profile = {
  firstName: string;
  lastName: string;
  job: string;
  /** Quando è cambiata la foto (null senza foto): la testata la chiede con ?v=… e il browser la tiene in cache. */
  photoAt: string | null;
  updatedAt: string;
};
/** La foto, già ridotta e ricodificata nel browser (senza dati EXIF come la posizione). */
export type ProfilePhoto = { mime: "image/jpeg"; data: string; updatedAt: string };

const clean = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export function cleanProfile(
  input: { firstName?: unknown; lastName?: unknown; job?: unknown },
  photoAt: string | null,
  now = new Date(),
): Profile {
  return {
    firstName: clean(input.firstName, 60),
    lastName: clean(input.lastName, 60),
    job: clean(input.job, 100),
    photoAt,
    updatedAt: now.toISOString(),
  };
}

/** Le iniziali per l'avatar senza foto ("" se non c'è il nome). */
export function initials(p: Pick<Profile, "firstName" | "lastName"> | null): string {
  if (!p) return "";
  return [p.firstName, p.lastName]
    .map((s) => Array.from(s.trim())[0] ?? "")
    .join("")
    .toLocaleUpperCase("it-IT");
}

export function fullName(p: Pick<Profile, "firstName" | "lastName"> | null): string {
  return p ? `${p.firstName} ${p.lastName}`.trim() : "";
}

/** Il lato della foto salvata, in pixel: basta per l'avatar e per la pagina, e pesa poche decine di KB. */
export const PHOTO_SIDE = 320;
export const PHOTO_MAX_BYTES = 300 * 1024;

/**
 * La foto arriva dal browser come data URL JPEG (photo-input.tsx la ritaglia e la ricodifica, e così
 * toglie i dati EXIF). Si accetta solo un JPEG vero e non troppo grande.
 */
export function parsePhotoDataUrl(raw: unknown): { ok: true; data: string } | { ok: false; error: string } {
  const s = String(raw ?? "");
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(s);
  if (!m) return { ok: false, error: "Foto non valida: scegli un’immagine JPEG, PNG o simile" };
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length > PHOTO_MAX_BYTES) return { ok: false, error: "Foto troppo grande" };
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { ok: false, error: "Foto non valida" };
  return { ok: true, data: m[1] };
}
