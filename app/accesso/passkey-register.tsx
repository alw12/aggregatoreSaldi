"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { passkeyLabel, rememberPasskey } from "@/lib/passkey-device";

/** Aggiunge una passkey per questo dispositivo (o per il gestore di password che la sincronizza). */
const noSubscribe = () => () => {};

export function PasskeyRegister() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Sul server si suppone di sì (il primo render deve coincidere), nel browser lo si chiede davvero
  const supported = useSyncExternalStore(noSubscribe, browserSupportsWebAuthn, () => true);
  const faceId = useSyncExternalStore(noSubscribe, passkeyLabel, () => "passkey") === "Face ID";

  async function add() {
    setMsg(null);
    setBusy(true);
    try {
      const post = (body: unknown) => fetch("/api/passkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const opt = await post({ step: "options" });
      const optionsJSON = await opt.json();
      if (!opt.ok) throw new Error(optionsJSON.error ?? "Non riesco a preparare la passkey");
      const response = await startRegistration({ optionsJSON });
      const res = await post({ step: "verify", response, name: name.trim() || (faceId ? "iPhone" : "") });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Passkey non salvata");
      rememberPasskey();
      setMsg({ ok: true, text: faceId ? "Face ID attivo: dal prossimo accesso Saldi te lo chiede da solo." : `Passkey “${data.name}” aggiunta.` });
      setName("");
      router.refresh();
    } catch (e) {
      if (e instanceof Error && e.name === "InvalidStateError") {
        rememberPasskey();
        setMsg({ ok: false, text: "Questo dispositivo ha già una passkey per Saldi." });
      } else if (e instanceof Error && e.name !== "NotAllowedError") setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  if (!supported) {
    return <p className="chart-note">Questo browser non supporta le passkey.</p>;
  }
  return (
    <div className="form-grid">
      <label>
        Nome (facoltativo)
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="es. iPhone, PC di casa" />
      </label>
      <button className="btn btn-primary" type="button" onClick={add} disabled={busy}>
        {busy ? "In corso…" : faceId ? "Attiva Face ID" : "Aggiungi una passkey"}
      </button>
      {msg && <div className={`notice ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
    </div>
  );
}
