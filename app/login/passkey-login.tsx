"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { forgetPasskey, hasPasskeyHere, passkeyLabel, rememberPasskey } from "@/lib/passkey-device";

/**
 * "Entra con Face ID" (o passkey): sfida dal server, firma del dispositivo (impronta, volto o PIN), verifica.
 * Con `auto`, se da questo dispositivo sei già entrato così, la richiesta parte da sola; annullandola restano
 * il pulsante e la password.
 */
const noSubscribe = () => () => {};

export function PasskeyLogin({ next, auto }: { next: string; auto: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Sul server si suppone di sì (il primo render deve coincidere), nel browser lo si chiede davvero
  const supported = useSyncExternalStore(noSubscribe, browserSupportsWebAuthn, () => true);
  const label = useSyncExternalStore(noSubscribe, passkeyLabel, () => "passkey");
  const asked = useRef(false);

  async function login() {
    setError(null);
    setBusy(true);
    try {
      const post = (body: unknown) => fetch("/api/passkey/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const optionsJSON = await (await post({ step: "options" })).json();
      const response = await startAuthentication({ optionsJSON });
      const res = await post({ step: "verify", response, next });
      const data = await res.json();
      if (!res.ok) {
        // Tolta da Impostazioni ▸ Accesso: inutile richiederla da soli la prossima volta
        if (res.status === 401) forgetPasskey();
        throw new Error(data.error ?? "Passkey non riconosciuta");
      }
      rememberPasskey();
      window.location.assign(data.next);
    } catch (e) {
      // Annullato dall'utente: niente messaggio
      if (e instanceof TypeError) setError("Non riesco a collegarmi: controlla la connessione e riprova.");
      else if (e instanceof Error && e.name !== "NotAllowedError") setError(e.message);
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!auto || asked.current || document.visibilityState !== "visible" || !browserSupportsWebAuthn() || !hasPasskeyHere()) return;
    asked.current = true;
    void Promise.resolve().then(login);
  });

  if (!supported) return null;
  return (
    <>
      <button className="btn" type="button" onClick={login} disabled={busy}>
        {busy ? "Verifica…" : `Entra con ${label}`}
      </button>
      {error && <div className="notice error">{error}</div>}
    </>
  );
}
