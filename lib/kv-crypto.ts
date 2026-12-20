import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const derived = new Map<string, Buffer>();

/**
 * Cifratura dei dati salvati (AES-256-GCM, autenticata). La chiave principale è SALDI_DATA_KEY
 * (32 byte in base64: `openssl rand -base64 32`, o una password casuale di almeno 32 caratteri); da lì con HKDF si ricavano due chiavi distinte:
 *
 * - `seal`/`open`: valori, con IV casuale a ogni scrittura. Il nome della chiave (e del campo)
 *   è dato associato: un valore copiato sotto un'altra chiave non si decifra.
 * - `sealName`/`openName`: nomi dei campi degli hash e membri di set e zset, che servono per
 *   cercare e aggiornare. Deterministici (stesso testo → stesso cifrato, per la stessa chiave Redis):
 *   l'IV è un HMAC del testo, come in AES-SIV, quindi IV uguali solo per testi uguali.
 *
 * Formato: "e1." o "d1." + base64url(iv 12 byte | cifrato | tag 16 byte). Quello che non ha questo
 * prefisso è un dato di prima della cifratura e si legge così com'è.
 */

const RANDOM = "e1.";
const DETERMINISTIC = "d1.";

export type DataKey = { id: string; enc: Buffer; det: Buffer; mac: Buffer };

/** La chiave da SALDI_DATA_KEY; null se non c'è. Lancia se c'è ma non è di 32 byte. */
export function dataKeyFrom(raw: string | undefined): DataKey | null {
  if (!raw?.trim()) return null;
  const text = raw.trim();
  const b = /^[A-Za-z0-9+/]{43}=$/.test(text) ? Buffer.from(text, "base64") : null;
  let master: Buffer;
  if (b?.length === 32) master = b;
  else if (text.length >= 32) {
    // Una password lunga (es. generata dal gestore di password): scrypt la rende una chiave da 32 byte
    master = derived.get(text) ?? scryptSync(text, "saldi-data-key", 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 ** 2 });
    derived.set(text, master);
  } else throw new Error("SALDI_DATA_KEY troppo corta: usa openssl rand -base64 32 o una password casuale di almeno 32 caratteri");
  const derive = (info: string) => Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), `saldi:${info}`, 32));
  const mac = derive("siv");
  return {
    // Impronta pubblica della chiave: dice con quale chiave sono cifrati i dati, senza rivelarla
    id: createHmac("sha256", derive("id")).update("saldi").digest("hex").slice(0, 12),
    enc: derive("enc"),
    det: derive("det"),
    mac,
  };
}

const b64 = (b: Buffer) => b.toString("base64url");

function encrypt(key: Buffer, iv: Buffer, text: string, aad: string): Buffer {
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]);
}

function decrypt(key: Buffer, blob: Buffer, aad: string): string {
  if (blob.length < 28) throw new Error("Dato cifrato troppo corto");
  const d = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
  d.setAAD(Buffer.from(aad, "utf8"));
  d.setAuthTag(blob.subarray(blob.length - 16));
  return Buffer.concat([d.update(blob.subarray(12, blob.length - 16)), d.final()]).toString("utf8");
}

export const isSealed = (v: unknown): v is string => typeof v === "string" && (v.startsWith(RANDOM) || v.startsWith(DETERMINISTIC));

/** Un valore qualsiasi (JSON) cifrato con IV casuale. */
export function seal(k: DataKey, value: unknown, aad: string): string {
  return RANDOM + b64(encrypt(k.enc, randomBytes(12), JSON.stringify(value === undefined ? null : value), aad));
}

export function open(k: DataKey, sealed: string, aad: string): unknown {
  if (!sealed.startsWith(RANDOM)) throw new Error("Non è un valore cifrato");
  return JSON.parse(decrypt(k.enc, Buffer.from(sealed.slice(RANDOM.length), "base64url"), aad));
}

/** Un nome (campo di hash, membro di set) cifrato sempre allo stesso modo per la stessa chiave Redis. */
export function sealName(k: DataKey, name: string, aad: string): string {
  const iv = createHmac("sha256", k.mac).update(aad).update("\0").update(name).digest().subarray(0, 12);
  return DETERMINISTIC + b64(encrypt(k.det, iv, name, aad));
}

export function openName(k: DataKey, sealed: string, aad: string): string {
  if (!sealed.startsWith(DETERMINISTIC)) throw new Error("Non è un nome cifrato");
  const blob = Buffer.from(sealed.slice(DETERMINISTIC.length), "base64url");
  const name = decrypt(k.det, blob, aad);
  // L'IV deve essere quello che il nome dà: un IV scelto da altri non passa
  const iv = createHmac("sha256", k.mac).update(aad).update("\0").update(name).digest().subarray(0, 12);
  if (!timingSafeEqual(iv, blob.subarray(0, 12))) throw new Error("Nome cifrato non valido");
  return name;
}

/** HMAC per pseudonimizzare un dato da usare solo come chiave (es. l'IP dei tentativi di accesso). */
export function pseudonym(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url").slice(0, 22);
}
