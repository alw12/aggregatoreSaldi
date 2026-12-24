"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { searchPages } from "@/lib/page-search";
import { Icon } from "./icons";

const OPEN = "saldi:cerca";

/** La lente in testata. */
export function SearchButton() {
  return (
    <button className="btn btn-quiet icon-btn" type="button" onClick={() => document.dispatchEvent(new Event(OPEN))} title="Cerca una pagina (Ctrl K)">
      <Icon name="search" size={20} />
      <span className="sr-only">Cerca una pagina</span>
    </button>
  );
}

/**
 * Cerca una pagina: scrivi e ci vai (anche con Ctrl/⌘ K, frecce e Invio). L'ultima voce porta lo stesso testo nella
 * ricerca dei movimenti. Sta nel layout e non nella testata: aperta sopra uno scheletro, resta quando arriva la pagina.
 */
export function PageSearch() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const path = usePathname();
  // Prima del login non c'è dove andare
  const off = path.startsWith("/login") || path.startsWith("/oauth");

  const close = () => dialog.current?.close();

  useEffect(() => {
    if (off) return;
    const show = () => {
      // Un'altra finestra aperta (il cedolino) resta davanti
      if (document.querySelector("dialog[open]")) return;
      setQ("");
      setAt(0);
      setOpen(true);
      dialog.current?.showModal();
      // Nello stesso tocco, altrimenti l'iPhone non apre la tastiera
      input.current?.focus();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      show();
    };
    document.addEventListener(OPEN, show);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener(OPEN, show);
      document.removeEventListener("keydown", onKey);
    };
  }, [off]);

  const text = q.trim();
  const rows = open
    ? [
        ...searchPages(q).map((p) => ({ href: p.href, title: p.title, group: p.group, moves: false })),
        { href: text ? `/movimenti?q=${encodeURIComponent(text)}` : "/movimenti?cerca=1", title: text ? `Cerca “${text}” nei movimenti` : "Cerca nei movimenti", group: "", moves: true },
      ]
    : [];

  const move = (to: number) => {
    setAt(to);
    list.current?.children[to]?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") move((at + 1) % rows.length);
    else if (e.key === "ArrowUp") move((at - 1 + rows.length) % rows.length);
    // isComposing: l'Invio che conferma un accento o un suggerimento non deve cambiare pagina
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) (list.current?.children[at] as HTMLElement | undefined)?.click();
    else return;
    e.preventDefault();
  };

  if (off) return null;
  return (
    <dialog
      ref={dialog}
      className="find"
      aria-label="Cerca una pagina"
      onClose={() => setOpen(false)}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="find-box">
        <div className="find-head">
          <Icon name="search" size={20} />
          <input
            ref={input}
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
              list.current?.scrollTo({ top: 0 });
            }}
            onKeyDown={onKeyDown}
            placeholder="Dove vuoi andare?"
            aria-label="Cerca una pagina"
            role="combobox"
            aria-expanded={open}
            aria-controls="find-list"
            aria-activedescendant={open ? `find-${at}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={60}
          />
          <button className="btn btn-ghost" type="button" onClick={close}>Chiudi</button>
        </div>
        <div className="find-list" id="find-list" role="listbox" aria-label="Pagine" ref={list}>
          {rows.map((r, i) => (
            <Link
              key={r.moves ? "moves" : r.href}
              id={`find-${i}`}
              href={r.href}
              prefetch={false}
              role="option"
              aria-selected={i === at}
              tabIndex={-1}
              className={`find-row${r.moves ? " find-moves" : ""}`}
              onClick={close}
            >
              <span>{r.title}</span>
              {r.group && <span className="find-group">{r.group}</span>}
            </Link>
          ))}
        </div>
      </div>
    </dialog>
  );
}
