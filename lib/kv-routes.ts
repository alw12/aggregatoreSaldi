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
