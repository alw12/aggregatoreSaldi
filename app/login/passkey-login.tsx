"use client";

import { useState, useSyncExternalStore } from "react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";

/** "Entra con passkey": sfida dal server, firma del dispositivo (impronta, volto o PIN), verifica. */
const noSubscribe = () => () => {};

export function PasskeyLogin({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Sul server si suppone di sì (il primo render deve coincidere), nel browser lo si chiede davvero
  const supported = useSyncExternalStore(noSubscribe, browserSupportsWebAuthn, () => true);

  async function login() {
    setError(null);
    setBusy(true);
    try {
      const post = (body: unknown) => fetch("/api/passkey/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const optionsJSON = await (await post({ step: "options" })).json();
      const response = await startAuthentication({ optionsJSON });
      const res = await post({ step: "verify", response, next });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Passkey non riconosciuta");
      window.location.assign(data.next);
    } catch (e) {
      // Annullato dall'utente: niente messaggio
      if (e instanceof Error && e.name !== "NotAllowedError") setError(e.message);
      setBusy(false);
    }
  }

  if (!supported) return null;
  return (
    <>
      <button className="btn" type="button" onClick={login} disabled={busy}>
        {busy ? "Verifica…" : "Entra con passkey"}
      </button>
      {error && <div className="notice error">{error}</div>}
    </>
  );
}
