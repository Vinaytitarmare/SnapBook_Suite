# Snapbook

Snapbook is a multi-platform bookmark archive and AI summarization suite composed of three separate projects that share a unified card schema:

- **`snap-book/`** — Expo React Native mobile app (Android/iOS) with share-sheet capture, clipboard link detection, offline queue, and local backup/restore.
- **`snapbook-web/`** — React.js (Vite) editorial web dashboard paired with a zero-framework Node.js server (`server.js`) providing multi-user JWT authentication, Supabase storage, and a `/health` endpoint.
- **`snapbook-extension/`** — Manifest V3 browser extension (Edge, Chrome, Brave) with a clean archival paper UI, client-side Gemini summarization, right-click quick save, and Supabase cloud sync.

---

## Repository Structure

```text
snapbook/
├── render.yaml
├── README.md
├── snap-book/                  # Expo React Native mobile app
│   ├── App.js
│   ├── app.json
│   ├── eas.json
│   ├── index.js
│   ├── assets/
│   └── utils/
│       ├── extractor.js
│       ├── gemini.js
│       └── storage.js
├── snapbook-web/               # React web app + Node API server
│   ├── .env.example
│   ├── auth.js
│   ├── index.html
│   ├── server.js
│   ├── supabase_schema.sql
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── styles.css
│       └── utils/
│           ├── api.js
│           ├── gemini.js
│           └── storage.js
└── snapbook-extension/         # Manifest V3 browser extension
    ├── .env.example
    ├── background.js
    ├── build-config.mjs
    ├── config.js
    ├── content-script.js
    ├── manifest.json
    ├── popup.css
    ├── popup.html
    ├── popup.js
    └── icons/
```

---

## Architecture Overview

- **One Render Web Service:** `snapbook-web/server.js` serves both the compiled Vite React frontend (`dist/`) and the `/api/*` REST API plus `/health`. No separate backend service is required.
- **Multi-user isolation:** Every account has its own private Supabase card library scoped by `user_id`. Local browser storage is namespaced per user (`snapbook_posts_<userId>`), cleared on sign-out, and extension sync messages carry and verify `userId`.
- **Custom JWT auth:** Password hashing uses Node's built-in `crypto.scryptSync` with per-user random salt and `timingSafeEqual`. Tokens are HS256 JWTs signed with `JWT_SECRET` and expire according to `JWT_EXPIRES_IN`.
- **Client-side AI summarization:** Gemini API calls go directly from each user's browser, extension, or mobile app using their own API key saved locally in Settings. Your server never handles or stores Gemini API keys.

### Shared Card Schema

```json
{
  "id": "unique-id",
  "url": "https://example.com/article",
  "name": "Clean Title",
  "platform": "youtube | linkedin | instagram | medium | twitter | web",
  "summary": "Concise 2-3 sentence summary or captured description.",
  "emotion": "Educational 💡",
  "keywords": ["tag1", "tag2", "tag3"],
  "timestamps": [
    { "time": "01:25", "seconds": 85, "label": "Section topic" }
  ],
  "userNote": "Personal note",
  "isStarred": false,
  "isQueued": false,
  "createdAt": "2026-12-27T00:00:00.000Z"
}
```

---

## 1. Supabase Database Setup

1. Create a free project at https://supabase.com.
2. Open **SQL Editor** → **New Query**.
3. Paste and run [`snapbook-web/supabase_schema.sql`](snapbook-web/supabase_schema.sql).
   - Creates `public.snapbook_users` and `public.snapbook_cards` with foreign-key cascade delete and index `(user_id, created_at desc)`.
   - Enables Row Level Security with no public policies so only your server's `SUPABASE_SERVICE_ROLE_KEY` can access the tables.
4. From **Project Settings → API**, copy:
   - **Project URL** (`SUPABASE_URL`)
   - **service_role secret key** (`SUPABASE_SERVICE_ROLE_KEY`)

---

## 2. Web App & Backend (`snapbook-web/`)

### Environment Variables

Copy `snapbook-web/.env.example` to `snapbook-web/.env` (or configure in Render):

```env
PORT=3000
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
JWT_SECRET=replace-with-a-long-random-secret-key
JWT_EXPIRES_IN=7d
ALLOWED_ORIGINS=*
```

`JWT_EXPIRES_IN` accepts `s`, `m`, `h`, or `d` units (for example `30m`, `24h`, `7d`, `30d`, `3600s`).

### API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `HEAD` | `/health` | Public | Health check for Render and uptime monitors |
| `GET` / `HEAD` | `/api/health` | Public | Alias for `/health` |
| `POST` | `/api/auth/register` | Public | Register a new account and return a JWT |
| `POST` | `/api/auth/login` | Public | Authenticate user and return a JWT |
| `GET` | `/api/auth/me` | Bearer JWT | Return current user and token expiry |
| `GET` | `/api/cards` | Bearer JWT | List all cards for the signed-in user |
| `POST` | `/api/cards` | Bearer JWT | Create or upsert a card (ownership-checked) |
| `PUT` | `/api/cards/:id` | Bearer JWT | Update a card owned by the user |
| `DELETE` | `/api/cards/:id` | Bearer JWT | Delete a card owned by the user |
| `POST` | `/api/cards/sync` | Bearer JWT | Bulk upsert cards for the user (skips foreign IDs) |

### Run Locally

**Production-equivalent (UI + API on port 3000):**

```bash
cd snapbook-web
npm install
npm run build
npm start
```

**Development mode (Vite HMR on port 5173, proxying `/api/*` to port 3000):**

```bash
cd snapbook-web
npm start
```

In a second terminal:

```bash
cd snapbook-web
npm run dev
```

### Deploy on Render

1. Push this repository to GitHub (already done).
2. Sign in to https://dashboard.render.com.
3. Click **New + → Blueprint** and select this repository (uses root [`render.yaml`](render.yaml)), **or** click **New + → Web Service** with:
   - **Root Directory:** `snapbook-web`
   - **Runtime:** Node
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
4. Add environment variables in **Render → Environment**:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `JWT_SECRET` (long random string, auto-generated if using Blueprint)
   - `JWT_EXPIRES_IN` (e.g. `7d`)
   - `ALLOWED_ORIGINS` (`*`, or your site URL; `chrome-extension://` origins are allowed)
5. Deploy and verify `https://<your-app>.onrender.com/health` returns:
   ```json
   {
     "status": "ok",
     "service": "snapbook-web",
     "supabaseConfigured": true,
     "authConfigured": true
   }
   ```
6. **Keep free tier awake:** Create a free monitor on UptimeRobot or cron-job.org pinging `GET https://<your-app>.onrender.com/health` every 5–14 minutes.

---

## 3. Browser Extension (`snapbook-extension/`)

### Configure Website URL

1. Copy `snapbook-extension/.env.example` to `snapbook-extension/.env`.
2. Set `SNAPBOOK_WEB_URL` to your deployed Render URL (or `http://localhost:3000` for local testing):
   ```env
   SNAPBOOK_WEB_URL=https://<your-app>.onrender.com
   ```
3. Run the config generator so `config.js` and `manifest.json` (`host_permissions` and `content_scripts[0].matches`) are synced with that exact origin:
   ```bash
   cd snapbook-extension
   npm run build:config
   ```

### Load Locally (Edge / Chrome / Brave)

1. Open `edge://extensions` (or `chrome://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `snapbook-extension/`.
4. Click the **User icon** on the `Save` tab to Sign In / Sign Up.
5. Open the **Settings (gear)** icon to add your Gemini API key, select a model, or override the Website URL.

### Publish on Microsoft Edge Add-ons Store

1. Run `npm run build:config` inside `snapbook-extension/` with your live Render URL set in `.env`.
2. Remove local dev files (`package.json`, `build-config.mjs`, `.env`, `.env.example`) from the packaged ZIP — keep only:
   - `manifest.json`
   - `config.js`
   - `background.js`
   - `content-script.js`
   - `popup.html`
   - `popup.css`
   - `popup.js`
   - `icons/`
3. Zip those files cleanly at the root of the archive (so `manifest.json` is directly inside the ZIP, not inside a subfolder).
4. Create a free developer account at https://partner.microsoft.com/dashboard/microsoftedge.
5. Click **Create new extension** → upload the ZIP package.
6. Fill in the Store Listing:
   - Description, screenshots (1280×800 recommended), category, and privacy policy URL (state clearly that Gemini API keys stay local on the user's device and bookmarked pages are saved to the user's Snapbook account).
   - Provide clear justification for each permission in **Certification notes** (`activeTab`, `scripting`, `storage`, `contextMenus`, `tabs`, and `host_permissions`).
7. Submit for review (Edge review typically takes a few days).

---

## 4. Mobile App (`snap-book/`)

### Verify & Run with Expo Go

```bash
cd snap-book
npm install
npx expo-doctor
npx expo start
```

Scan the QR code in Expo Go to test UI, clipboard capture, Gemini summarization, and offline queue.

### Build & Install Android APK (EAS Cloud Build)

```bash
cd snap-book
npm install -g eas-cli
eas login
eas build --platform android --profile preview
```

When finished, open the build link or scan the QR code on your Android phone, allow **Install unknown apps** if prompted, and install the APK. Native Android share-sheet capture (`expo-share-intent`) works in the installed APK.

---

## License

MIT
