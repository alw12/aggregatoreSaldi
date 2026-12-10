"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";

/** Aggiunge una passkey per questo dispositivo (o per il gestore di password che la sincronizza). */
const noSubscribe = () => () => {};

export function PasskeyRegister() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Sul server si suppone di sì (il primo render deve coincidere), nel browser lo si chiede davvero
  const supported = useSyncExternalStore(noSubscribe, browserSupportsWebAuthn, () => true);

  async function add() {
    setMsg(null);
    setBusy(true);
    try {
      const post = (body: unknown) => fetch("/api/passkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const opt = await post({ step: "options" });
      const optionsJSON = await opt.json();
      if (!opt.ok) throw new Error(optionsJSON.error ?? "Non riesco a preparare la passkey");
      const response = await startRegistration({ optionsJSON });
      const res = await post({ step: "verify", response, name });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Passkey non salvata");
      setMsg({ ok: true, text: `Passkey “${data.name}” aggiunta.` });
      setName("");
      router.refresh();
    } catch (e) {
      if (e instanceof Error && e.name === "InvalidStateError") setMsg({ ok: false, text: "Questo dispositivo ha già una passkey per Saldi." });
      else if (e instanceof Error && e.name !== "NotAllowedError") setMsg({ ok: false, text: e.message });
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
        {busy ? "In corso…" : "Aggiungi una passkey"}
      </button>
      {msg && <div className={`notice${msg.ok ? "" : " error"}`}>{msg.text}</div>}
    </div>
  );
}
