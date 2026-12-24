/**
 * Quali chiavi sono "a breve termine" e vanno su Redis invece che su Postgres: lock, cache,
 * codici e token che scadono, segni di "avviso già mandato" (pochi giorni o settimane) e i punti
 * della giornata del grafico (35 giorni). Tutto il resto (conti, movimenti archiviati, impostazioni,
 * storico, cedolini…) resta su Postgres.
 */
const SHORT_LIVED: RegExp[] = [
  /^saldi:bal:lock:/,
  /^saldi:debts:autopay-lock$/,
  /^saldi:atm:lock$/,
  /^saldi:intraday(:lock)?$/,
  /^saldi:px:/,
  /^saldi:inflation:/,
  /^saldi:tx:/, // cache dei movimenti (6 ore); l'archivio è saldi:txa:
  /^saldi:login:fail:/,
  /^saldi:passkey:ch:/,
  /^saldi:oauth:(consent|code|at|rt):/,
  /^saldi:oauth:reg-count$/,
  /^saldi:tg:(code|target)$/,
  /^saldi:tg:(coach|credits|low|nospend|salary|trip):/,
  /^saldi:year:sent:/,
  /^saldi:report:sent:/,
];

export function isShortLived(key: string): boolean {
  return SHORT_LIVED.some((re) => re.test(key));
}

/**
 * Dati a lungo termine letti a ogni apertura (Panoramica, movimenti, testata): l'originale resta su Postgres, ma si
 * leggono da una copia su Redis (lib/kv-hot.ts). Quelli che si aprono di rado (PDF dei cedolini, foto, scontrini, 730,
 * file importati, OAuth, passkey, segni dei backup) stanno solo su Postgres.
 */
const HOT = new Set(
  [
    "crypto", // il segno che la cifratura è completa: si legge a ogni avvio
    "sessions", "overrides", "account-prefs", "manual-accounts", "bal:refreshAt",
    "history", "manual-moves", "atm", "imports",
    "portfolio", "bonds", "cards", "card-names", "card-accounts", "debts", "beni", "auto",
    "budget", "catrules", "catpatterns", "catcustom", "tags", "tags:oneoff", "tags:category", "payslips", "payslip-settings", "credits", "deadlines", "subs:marks",
    "forecast", "goals", "health", "health:weights", "pension-funds", "pension-public", "pension-settings", "profile",
  ].map((k) => `saldi:${k}`),
);
const HOT_RE = /^saldi:bal:(?!lock:)/; // l'ultima lettura dei saldi di ogni banca
const ARCHIVE_RE = /^saldi:txa:(?!deep:).+:(\d{4})$/;

export function isHot(key: string, year = new Date().getUTCFullYear()): boolean {
  if (HOT.has(key) || HOT_RE.test(key)) return true;
  // L'archivio dei movimenti: gli anni che si vedono in tutte le pagine (ultimi 13 mesi), non quelli prima
  const y = ARCHIVE_RE.exec(key)?.[1];
  return y !== undefined && Number(y) >= year - 1;
}
