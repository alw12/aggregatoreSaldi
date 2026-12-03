"use client";

import { useEffect, useRef, useState } from "react";

const post = (action: string) =>
  fetch("/api/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).then((r) => r.json());

/** Collega il bot Telegram: link "/start <codice>", poi controlla da solo ogni 3 secondi se hai premuto Avvia. */
export function TelegramControl({ linked: initial, fromEnv, isOwner, commands: initialCommands }: { linked: boolean; fromEnv: boolean; isOwner: boolean; commands: boolean }) {
  const [linked, setLinked] = useState(initial);
  const [commands, setCommands] = useState(initialCommands);
  const [link, setLink] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  async function start() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await post("link");
      if (!res.url) throw new Error(res.error ?? "errore");
      setLink(res.url);
      window.open(res.url, "_blank", "noopener");
      let tries = 0;
      timer.current = setInterval(async () => {
        tries++;
        const c = await post("confirm").catch(() => ({ linked: false }));
        if (c.linked) {
          clearInterval(timer.current!);
          setLinked(true);
          setCommands(!!c.commands);
          setLink(null);
          setMsg("Collegato: ti ho scritto su Telegram.");
        } else if (tries >= 60) {
          clearInterval(timer.current!);
          setMsg("Non ho visto il tuo /start: riprova.");
          setLink(null);
        }
      }, 3000);
    } catch (e) {
      setMsg(`Non riesco a parlare con il bot: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    const res = await post("test").catch(() => ({ ok: false }));
    setMsg(res.ok ? "Inviato: guarda su Telegram." : `Non inviato${res.error ? `: ${res.error}` : ""}.`);
    setBusy(false);
  }

  async function activate() {
    setBusy(true);
    setMsg(null);
    const res = await post("commands").catch((e) => ({ error: String(e) }));
    if (res.ok) {
      setCommands(true);
      setMsg("Comandi attivi: su Telegram tocca ☰ accanto al campo di testo, o scrivi /menu.");
    } else setMsg(`Non attivati: ${res.error ?? "errore"}`);
    setBusy(false);
  }

  async function unlink() {
    setBusy(true);
    await post("unlink").catch(() => undefined);
    setLinked(false);
    setCommands(false);
    setBusy(false);
  }

  if (!isOwner) return <p className="chart-note">{linked ? "Telegram è collegato." : "Telegram non è collegato."} Solo il proprietario può cambiarlo.</p>;

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {linked ? (
          <>
            <span className="change up">Collegato</span>
            {commands ? (
              <span className="change up">Comandi attivi</span>
            ) : (
              <button className="btn btn-primary" type="button" onClick={activate} disabled={busy}>Attiva i comandi</button>
            )}
            <button className="btn" type="button" onClick={test} disabled={busy}>Prova</button>
            {!fromEnv && <button className="btn btn-ghost danger" type="button" onClick={unlink} disabled={busy}>Scollega</button>}
          </>
        ) : link ? (
          <p className="chart-note" style={{ margin: 0 }}>
            Nel bot premi <strong>Avvia</strong> (se non si è aperto: <a href={link} target="_blank" rel="noopener">apri il bot</a>). Aspetto la conferma…
          </p>
        ) : (
          <button className="btn btn-primary" type="button" onClick={start} disabled={busy}>Collega Telegram</button>
        )}
      </div>
      {msg && <p className="chart-note" style={{ margin: "10px 0 0" }}>{msg}</p>}
    </div>
  );
}
