# FE-Step 1: Project setup, theme, i18n, formatters

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 1 to 4 and 7.

Build:
- `frontend/` with Vite (React, JavaScript), path alias `@/` → `src/`, ESLint, Prettier, Vitest with jsdom and
  Testing Library, MSW set up in `src/test/setup.js`. Scripts: `dev`, `build`, `preview`, `lint`, `test`.
- Tailwind v4 (`@tailwindcss/vite`) and shadcn/ui init (JavaScript, `src/components/ui`). Theme tokens, radius and
  font from `DESIGN.md` sections 1 to 3 in `src/index.css`. Hind Siliguri via `@fontsource/hind-siliguri`.
- Add these shadcn components: button, input, label, textarea, select, checkbox, radio-group, switch, form (or field),
  card, badge, dialog, alert-dialog, sheet, dropdown-menu, tabs, table, skeleton, sonner, tooltip, popover, calendar,
  command, avatar, separator, scroll-area, progress, alert, breadcrumb, sidebar, accordion, toggle-group, carousel,
  chart. Add badge variants `success`, `warning`, `info`, `neutral`, `danger`, `progress`.
- `vite.config.js`: proxy `/api` and `/socket.io` to `http://localhost:3000` (ws on for socket). `.env.example` with
  `VITE_API_URL=` (empty in development), `VITE_SOCKET_URL=` (empty = same origin) and `VITE_GOOGLE_CLIENT_ID=`.
- `src/i18n`: i18next with `bn.json` (default) and `en.json`; key groups `common`, `nav`, `status`, `errors`,
  `notifications`, `validation`, plus one per module as steps add them. Fill `status.*` for every value in
  `DESIGN.md` section 7.
- `src/lib/format.js`: `formatMoney(str, lang)`, `formatQuantity(str, unit, lang)`, `formatPricePerUnit`,
  `formatDateTime(iso, lang)`, `formatDate(yyyyMmDd, lang)`, `formatRelative(iso, lang)`, `dhakaToday()`,
  `pickName(obj, lang)` (uses `name_bn`/`name_en`, falls back to the other), `toLocaleDigits`.
  Money: `Intl.NumberFormat` with `bn-BD` or `en-BD`, currency BDT, formatting the string directly so no float error.
- Dev-only page `/dev/ui` (only when `import.meta.env.DEV`) showing the colours, type scale, buttons, badges for every
  status, inputs and skeletons, so the design can be checked at a glance.
- Do not open any `.env` file. Tell me in the report what to set in `backend/.env` for local use: `CORS_ORIGINS` and
  `APP_URL` both `http://localhost:5173` (variable names are read from `backend/src/config/env.js`), and that
  development must use Chrome, Edge or Firefox because the refresh cookie is always `Secure`.

Tests: every formatter, both languages: `"1250.5"` → `৳১,২৫০.৫০` and `৳1,250.50`; `"0.10"`; large values; a UTC
instant shown in Dhaka time across midnight; `dhakaToday()` at 23:30 UTC; `pickName` fallback.

Check by hand: `/dev/ui` at 360 px and desktop, Bengali and English.
