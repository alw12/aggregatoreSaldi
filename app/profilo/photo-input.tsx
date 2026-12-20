"use client";

import { useState } from "react";
import { PHOTO_SIDE } from "@/lib/profile";

/**
 * Sceglie la foto e la prepara nel browser: ritaglio quadrato al centro, lato PHOTO_SIDE, JPEG.
 * Ricodificandola si perdono i dati EXIF (posizione, dispositivo). Al server arriva il data URL nel campo "photo".
 */
export function PhotoInput({ current, initials }: { current: string | null; initials: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    if (!file) return setPreview(null);
    if (!file.type.startsWith("image/")) return setError("Scegli un’immagine");
    try {
      const img = await createImageBitmap(file, { imageOrientation: "from-image" });
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = PHOTO_SIDE;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, PHOTO_SIDE, PHOTO_SIDE);
      img.close();
      setPreview(canvas.toDataURL("image/jpeg", 0.85));
    } catch {
      setError("Questa immagine non si apre: prova con un JPEG o un PNG");
    }
  }

  const shown = preview ?? current;
  return (
    <div className="profile-photo-field">
      <span className="avatar avatar-lg" aria-hidden>
        {shown ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- foto privata, già piccola: niente ottimizzatore di immagini */}
            <img src={shown} alt="" width={96} height={96} />
          </>
        ) : (
          initials || "?"
        )}
      </span>
      <div className="profile-photo-pick">
        <input type="file" accept="image/*" aria-label="Foto del profilo" onChange={(e) => pick(e.target.files?.[0])} />
        <input type="hidden" name="photo" value={preview ?? ""} />
        {error && <p className="chart-note" style={{ color: "var(--negative)" }}>{error}</p>}
        <p className="form-hint">Ritagliata al centro e salvata cifrata, senza i dati della posizione.</p>
      </div>
    </div>
  );
}
