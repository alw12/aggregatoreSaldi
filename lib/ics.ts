/** Calendario in formato iCalendar (RFC 5545), per Google e Apple Calendar. Logica pura (testata in ics.test.ts). */
export type CalendarEvent = { uid: string; date: string; title: string; note?: string };

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Righe di al massimo 75 byte, senza spezzare una lettera accentata; quelle dopo cominciano con uno spazio. */
export function fold(line: string): string {
  const parts: string[] = [];
  let cur = "", size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  return [...parts, cur].join("\r\n ");
}

const day = (iso: string) => iso.replace(/-/g, "");
const next = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function toIcs(events: CalendarEvent[], stamp: Date): string {
  const at = stamp.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Saldi//Scadenze//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Saldi", "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H"];
  for (const e of events)
    lines.push(
      "BEGIN:VEVENT",
      `UID:${esc(e.uid)}@saldi`,
      `DTSTAMP:${at}`,
      `DTSTART;VALUE=DATE:${day(e.date)}`,
      `DTEND;VALUE=DATE:${day(next(e.date))}`,
      `SUMMARY:${esc(e.title)}`,
      ...(e.note ? [`DESCRIPTION:${esc(e.note)}`] : []),
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
