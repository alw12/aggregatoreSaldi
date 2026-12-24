/** Lato browser: ricorda se su questo dispositivo si entra con una passkey. Solo un sì/no, nessun segreto. */
const KEY = "saldi:passkey-here";

export function hasPasskeyHere(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberPasskey(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {}
}

export function forgetPasskey(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/** Il nome che l'utente conosce: "Face ID" su iPhone, altrove il generico "passkey" (impronta, volto o PIN). */
export function passkeyLabel(): "Face ID" | "passkey" {
  return /iPhone/.test(navigator.userAgent) ? "Face ID" : "passkey";
}
