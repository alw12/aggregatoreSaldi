import "server-only";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { NextRequest, NextResponse } from "next/server";
import { redis } from "./store";

/**
 * Passkey del proprietario (WebAuthn): entrano con impronta, volto o PIN del dispositivo al posto della password.
 * Solo il proprietario: il bot resta a password. Le chiavi pubbliche stanno su Redis, le sfide durano 5 minuti
 * e si usano una volta sola.
 */
export type StoredPasskey = {
  id: string; // credential id, base64url
  publicKey: string; // base64url
  counter: number;
  transports?: string[];
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

const KEY = "saldi:passkeys";
const CHALLENGE_COOKIE = "saldi_pk_ch";
const CHALLENGE_SECONDS = 300;
const RP_NAME = "Saldi";
// Fisso: l'utente WebAuthn è uno solo, il proprietario
const USER_ID = new TextEncoder().encode("saldi-owner");

export async function listPasskeys(): Promise<StoredPasskey[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, StoredPasskey>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removePasskey(id: string): Promise<void> {
  await redis()?.hdel(KEY, id);
}

/** rpID e origine dalla richiesta: la passkey vale per il dominio da cui la registri (su Vercel, quello di produzione). */
function party(request: NextRequest) {
  return { rpID: request.nextUrl.hostname, origin: request.nextUrl.origin };
}

async function saveChallenge(res: NextResponse, purpose: "reg" | "auth", challenge: string) {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const id = crypto.randomUUID();
  await r.set(`saldi:passkey:ch:${id}`, { purpose, challenge }, { ex: CHALLENGE_SECONDS });
  res.cookies.set(CHALLENGE_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/passkey", maxAge: CHALLENGE_SECONDS });
}

/** La sfida della richiesta, consumata: un secondo tentativo con la stessa non passa. */
async function takeChallenge(request: NextRequest, purpose: "reg" | "auth"): Promise<string | null> {
  const r = redis();
  const id = request.cookies.get(CHALLENGE_COOKIE)?.value;
  if (!r || !id || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const v = await r.getdel<{ purpose: string; challenge: string }>(`saldi:passkey:ch:${id}`);
  return v && v.purpose === purpose ? v.challenge : null;
}

export async function registrationOptions(request: NextRequest, res: NextResponse) {
  const existing = await listPasskeys();
  const { rpID } = party(request);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userID: USER_ID,
    userName: "Saldi",
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports as AuthenticatorTransport[] | undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await saveChallenge(res, "reg", options.challenge);
  return options;
}

export async function verifyRegistration(request: NextRequest, response: RegistrationResponseJSON, name: string): Promise<StoredPasskey> {
  const expectedChallenge = await takeChallenge(request, "reg");
  if (!expectedChallenge) throw new Error("Richiesta scaduta: riprova");
  const { rpID, origin } = party(request);
  const v = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  if (!v.verified || !v.registrationInfo) throw new Error("Passkey non verificata");
  const c = v.registrationInfo.credential;
  const pk: StoredPasskey = {
    id: c.id,
    publicKey: isoBase64URL.fromBuffer(c.publicKey),
    counter: c.counter,
    transports: c.transports,
    name: name.trim().slice(0, 40) || "Passkey",
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  await redis()!.hset(KEY, { [pk.id]: pk });
  return pk;
}

export async function authenticationOptions(request: NextRequest, res: NextResponse) {
  const { rpID } = party(request);
  // Passkey "rilevabili": niente elenco di credenziali, così la pagina di login non dice quali esistono
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  await saveChallenge(res, "auth", options.challenge);
  return options;
}

/** true se la risposta è firmata da una passkey registrata; aggiorna contatore e ultimo uso. */
export async function verifyAuthentication(request: NextRequest, response: AuthenticationResponseJSON): Promise<boolean> {
  const expectedChallenge = await takeChallenge(request, "auth");
  const r = redis();
  if (!expectedChallenge || !r) return false;
  const stored = await r.hget<StoredPasskey>(KEY, response.id);
  if (!stored) return false;
  const { rpID, origin } = party(request);
  try {
    const v = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: stored.id, publicKey: isoBase64URL.toBuffer(stored.publicKey), counter: stored.counter, transports: stored.transports as AuthenticatorTransport[] | undefined },
    });
    if (!v.verified) return false;
    await r.hset(KEY, { [stored.id]: { ...stored, counter: v.authenticationInfo.newCounter, lastUsedAt: new Date().toISOString() } });
    return true;
  } catch {
    return false;
  }
}
