import "server-only";

/** Lunghezza minima dei segreti condivisi (SYNC_TOKEN, CRON_SECRET). */
export const MIN_SECRET_LENGTH = 32;

export type BearerCheck = "ok" | "not-configured" | "missing" | "invalid";

/**
 * Controlla un header "Bearer <token>" contro un segreto, a tempo costante (digest SHA-256).
 * Spazi e a capo all'inizio e alla fine si ignorano, sia nell'header sia nel segreto: copiando il token
 * nelle variabili d'ambiente capita spesso di portarsi dietro un a capo. "Bearer" senza badare alle maiuscole.
 */
export async function checkBearer(header: string | null, expected: string | undefined): Promise<BearerCheck> {
  const secret = expected?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) return "not-configured";
  const m = header?.trim().match(/^bearer\s+(.+)$/i);
  if (!m) return "missing";
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(m[1].trim())),
    crypto.subtle.digest("SHA-256", enc.encode(secret)),
  ]);
  const va = new Uint8Array(a);
  const vb = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0 ? "ok" : "invalid";
}

export async function bearerMatches(header: string | null, expected: string | undefined): Promise<boolean> {
  return (await checkBearer(header, expected)) === "ok";
}

/** Risposta per un controllo non riuscito: dice cosa non va senza mai mostrare il segreto. */
export function bearerError(check: Exclude<BearerCheck, "ok">, name: string): { error: string; status: number } {
  if (check === "not-configured") {
    return { error: `${name} non è impostata sul server (o ha meno di ${MIN_SECRET_LENGTH} caratteri): aggiungila nelle variabili d'ambiente di Vercel e rifai il deploy`, status: 503 };
  }
  if (check === "missing") return { error: `manca l'header Authorization: Bearer <${name}>`, status: 401 };
  return { error: `token non valido: non coincide con ${name} impostata sul server`, status: 401 };
}
