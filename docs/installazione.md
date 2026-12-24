# Installare Saldi

Enable Banking, Vercel e l'uso in locale. Com'è fatto l'app è in [architettura.md](architettura.md).

## Setup

### 1. Enable Banking
1. Registrati su https://enablebanking.com/cp e crea un'applicazione **Production**.
   - Chiave: *Generate in the browser* → scarica il `.pem`.
   - Redirect URL: `https://<tuo-progetto>.vercel.app/api/eb/callback` (e `http://localhost:3000/api/eb/callback` se vuoi testare in locale, se accettato).
   - Privacy/Terms URL: in modalità restricted non vengono validati (va bene una pagina qualsiasi, es. un gist).
2. **Activate by linking accounts**: collega nel Control Panel i tuoi conti (Poste, BBVA, Revolut…). In modalità restricted l'API restituisce **solo** i conti collegati qui.
3. Annota l'**Application ID**.

### 2. Vercel
1. Importa il repo su Vercel.
2. Storage → Marketplace → **Neon** (Postgres, piano free) e **Upstash Redis** (piano free), meglio in `fra1` → collegali al progetto (impostano `DATABASE_URL` e `KV_REST_API_URL` / `KV_REST_API_TOKEN`). La tabella Postgres si crea da sola al primo avvio.
3. Environment Variables:
   - `APP_PASSWORD`: la tua password
   - `BOT_PASSWORD` (opzionale): password dell'utente bot
   - `AUTH_SECRET`: `openssl rand -base64 48`
   - `SALDI_DATA_KEY`: `openssl rand -base64 32`, la chiave che cifra i dati (tienine una copia nel gestore di password)
   - `EB_APP_ID`: Application ID
   - `EB_PRIVATE_KEY`: `base64 -w0 chiave.pem` (Linux) / `base64 -i chiave.pem` (macOS)
   - `SYNC_TOKEN` (facoltativo): `openssl rand -hex 32`, per la sincronizzazione automatica del portafoglio
   - `CRON_SECRET`: `openssl rand -hex 32`, per il job giornaliero
   - `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (facoltative): `npx web-push generate-vapid-keys`, per le notifiche push
   - `TELEGRAM_BOT_TOKEN` (facoltativa): token del bot creato con @BotFather (`/newbot`), per gli avvisi sulle spese; poi in **Avvisi** ▸ *Collega Telegram*
4. Per gli avvisi Telegram ogni ora: su GitHub, Settings ▸ Secrets and variables ▸ Actions, segreto `CRON_SECRET` (lo stesso di Vercel) e variabile `SALDI_URL` (indirizzo del sito).
5. Deploy, apri il sito, fai login, **+ Banca** e collega ogni banca.

### Locale
```bash
cp .env.example .env.local   # compila i valori
npm install
npm run dev
npm test        # vitest: numeri, simulatore, prestiti, rate automatiche, categorie, import, movimenti, avvisi
```
