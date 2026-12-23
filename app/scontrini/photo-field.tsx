"use client";

import { useState } from "react";
import { MAX_PHOTO } from "@/lib/receipt-limits";

/**
 * La foto dello scontrino, rimpicciolita nel browser: al massimo 1600 px per lato, JPEG. Ricodificandola si
 * perdono i dati EXIF (posizione, dispositivo). Al server arriva il data URL nel campo "photo".
 */
export function PhotoField({ current }: { current: string | null }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    setPreview(null);
    if (!file) return;
    try {
      const img = await createImageBitmap(file, { imageOrientation: "from-image" });
      const canvas = document.createElement("canvas");
      let out = "";
      // Uno scontrino lungo resta leggibile a 1600 px; se pesa ancora troppo si scende
      for (const [side, quality] of [[1600, 0.75], [1600, 0.55], [1200, 0.55], [900, 0.5]] as const) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * k);
        canvas.height = Math.round(img.height * k);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("canvas");
        ctx.fillStyle = "#fff"; // un PNG trasparente diventerebbe nero
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        out = canvas.toDataURL("image/jpeg", quality);
        if (out.length <= MAX_PHOTO) break;
      }
      img.close();
      if (out.length > MAX_PHOTO) throw new Error("size");
      setPreview(out);
    } catch {
      setError("Questa immagine non si apre: prova con un JPEG o un PNG");
    }
  }

  const shown = preview ?? current;
  return (
    <div className="receipt-pick">
      {/* eslint-disable-next-line @next/next/no-img-element -- foto privata, già piccola: niente ottimizzatore di immagini */}
      {shown && <img className="receipt-img" src={shown} alt="Foto dello scontrino" />}
      <label>
        {current ? "Cambia foto" : "Foto dello scontrino"}
        <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <input type="hidden" name="photo" value={preview ?? ""} />
      {error && <p className="form-hint receipt-err" role="alert">{error}</p>}
    </div>
  );
}
