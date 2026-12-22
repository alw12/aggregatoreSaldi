"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Icon } from "./icons";

/**
 * Rilegge saldi e prezzi. L'icona gira finché arrivano quelli nuovi, e la Panoramica resta a schermo: così nel
 * totale si vedono girare solo le cifre cambiate. Senza JavaScript, o se la richiesta non parte, è un modulo normale.
 */
export function RefreshButton() {
  const router = useRouter();
  const path = usePathname();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const busy = asking || pending;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setAsking(true);
    try {
      // Il server risponde con un rinvio alla Panoramica: qui non serve seguirlo
      const res = await fetch(form.action, { method: "POST", redirect: "manual" });
      if (!res.ok && res.type !== "opaqueredirect") throw new Error(String(res.status));
      start(() => {
        if (path !== "/") router.push("/");
        router.refresh();
      });
    } catch {
      form.submit();
    } finally {
      setAsking(false);
    }
  };

  return (
    <form method="post" action="/api/refresh" onSubmit={submit}>
      <button className="btn btn-quiet icon-btn" type="submit" title="Rileggi saldi e prezzi" aria-busy={busy}>
        <Icon name="refresh" size={20} />
        <span className="sr-only">{busy ? "Rilettura in corso" : "Rileggi saldi e prezzi"}</span>
      </button>
    </form>
  );
}
