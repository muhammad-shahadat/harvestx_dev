# HarvestX frontend

React app for HarvestX, the district-based farm-to-buyer marketplace for Bangladesh. It only calls the API in
`../backend`. Bengali is the default language; English is available from the language switch.

## Run

```
cd backend  && npm run dev      # API on http://localhost:3000
cd frontend && npm install && npm run dev   # app on http://localhost:5173
```

In development Vite proxies `/api` and `/socket.io` to `http://localhost:3000`, so the env values below stay empty.
Browsers do not store a `Secure` cookie on plain `http://` for every origin; if sign-in does not stick on Safari,
test in Chrome or Firefox (`localhost` is allowed there).

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with the proxy |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve `dist/` locally |
| `npm run lint` | ESLint |
| `npm test` | Vitest (no real backend is called) |
| `npm run i18n:check` | Fails when a key is in `bn.json` or `en.json` only, or has an empty value |

## Env values (build time)

Copy `.env.example` to `.env`. Never commit `.env`.

| Name | Development | Production |
|---|---|---|
| `VITE_API_URL` | empty (uses `/api/v1` through the proxy) | see the layout table |
| `VITE_SOCKET_URL` | empty (same origin) | see the layout table |
| `VITE_GOOGLE_CLIENT_ID` | optional; the Google button is hidden when empty | the same Google OAuth client the backend uses |

Vite reads these when it builds, so change them and rebuild (redeploy) after any edit.

## Deployment (Render static site)

`render.yaml` describes the static site: build `npm ci && npm run build`, publish `dist`, and a rewrite of every
path to `/index.html` so deep links and reloads work. `public/_redirects` holds the same fallback for hosts that read
that file. The backend always sets the refresh cookie `Secure`, so the deployed site must be on HTTPS.

Pick one layout. The backend values are set in the backend's environment, not here.

| | A. Same site name | B. Same-origin rewrite | C. Cross-site cookie |
|---|---|---|---|
| Example | `app.example.com` and `api.example.com` | `/api/*` and `/socket.io/*` on the frontend host rewritten to the API service | two `onrender.com` services |
| `VITE_API_URL` | `https://api.example.com/api/v1` | empty | `https://<api host>/api/v1` |
| `VITE_SOCKET_URL` | `https://api.example.com` | empty | `https://<api host>` |
| Backend `COOKIE_SAMESITE` | `lax` | `strict` (default) or `lax` | `none` |
| Backend `CORS_ORIGINS` | `https://app.example.com` | `https://<frontend host>` | `https://<frontend host>` |
| Backend `APP_URL` | `https://app.example.com` | `https://<frontend host>` | `https://<frontend host>` |
| Backend `TRUST_PROXY` | `1` | `1` or `2` (proxies in front of the API) | `1` |
| `render.yaml` | no change | uncomment the two `/api/*` and `/socket.io/*` rewrites above the fallback | no change |

`CORS_ORIGINS` is a list of exact origins: no path, no `*`. After deploying, check once: sign in, reload (you stay
signed in), open a chat (the socket connects), start a payment (it opens the app's payment page). Option C can lose
the refresh cookie under Safari and Chrome third-party cookie limits, and then every reload signs the user out.
Option B is not verified: check that the static host can proxy a rewrite to another service and carry WebSocket.

## Folder layout

```
src/
  main.jsx, App.jsx        providers, router, page-title hook
  routes/                  route table, guards (RequireAuth, RequireRole, RequirePermission), error boundary
  layouts/                 PublicLayout, AppLayout, StaffLayout, RoleLayout, PaymentLayout
  lib/                     api.js (axios, refresh), socket.js, format.js, errors.js, constants.js, pageTitles.js
  stores/                  authStore, uiStore (zustand)
  i18n/                    index.js, bn.json, en.json
  components/ui/           shadcn components (generated)
  components/common/       shared app components (Money, Quantity, StatusBadge, EmptyState, ...)
  features/<module>/       api.js (query hooks), components/, pages/, schemas.js
  test/                    setup, MSW handlers
public/                    favicon, manifest, _redirects
scripts/                   i18nCheck.mjs
```

More: `CLAUDE.md` (rules), `DESIGN.md` (look), `API_NOTES.md` (facts read from the backend).
