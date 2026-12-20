import "server-only";
import { cache } from "react";
import { kv } from "./store";
import type { Profile, ProfilePhoto } from "./profile";

// Dati a lungo termine: stanno su Postgres e, con SALDI_DATA_KEY, sono cifrati come il resto
const KEY = "saldi:profile";
const PHOTO = "saldi:profile:photo";

export const getProfile = cache(async (): Promise<Profile | null> => (await kv()?.get<Profile>(KEY).catch(() => null)) ?? null);

export async function getPhoto(): Promise<ProfilePhoto | null> {
  return (await kv()?.get<ProfilePhoto>(PHOTO).catch(() => null)) ?? null;
}

/** Salva il profilo e, se c'è, la foto nuova (data = JPEG in base64); photo null la toglie. */
export async function saveProfile(p: Profile, photo?: { data: string } | null): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const tx = r.multi();
  if (photo) {
    const saved: ProfilePhoto = { mime: "image/jpeg", data: photo.data, updatedAt: p.updatedAt };
    tx.set(PHOTO, saved);
    p = { ...p, photoAt: p.updatedAt };
  } else if (photo === null) {
    tx.del(PHOTO);
    p = { ...p, photoAt: null };
  }
  tx.set(KEY, p);
  await tx.exec();
}
