# HarvestX Frontend Rules

React app for HarvestX, the district-based farm-to-buyer marketplace for Bangladesh. The backend in `../backend` is
finished; the frontend only calls its API. These rules apply to files in `frontend/`. The root `CLAUDE.md` is for
`backend/` only.

## Where things are
- `FRONTEND_PLAN.md` (repo root): the full plan. Do not load it whole. Each build step has its own file in
  `plan_steps/fe-step-XX.md`; read only the step you are building.
- `frontend/DESIGN.md`: colours, type, components and page patterns. Read it when a step builds UI you have not built
  before; components already built follow it, so reuse them instead.
- `frontend/API_NOTES.md`: facts already read from the backend (auth payloads and error codes, cookie and origin
  rules, list shapes, socket, dashboards, payments, notification types, order detail). Read it first for any
  auth, payment, socket, dashboard or notification work.
- API facts: `API_PLAN.md` (grep the endpoint row, do not load the file), and the backend code itself
  (`backend/src/routes`, `validators`, `controllers`, `services`). Field names, body shapes and payload shapes come
  from the backend validators and controllers and from `API_NOTES.md`, never from guessing.
  `backend/postman/harvestx.postman_collection.json` has request bodies and test scripts, not saved responses; real
  response shapes come from the backend code and `API_NOTES.md`.
- Never read or print any `.env` file. Ask me for a value instead.

## Working rules
- Build only the current step. Do not start the next one. Do not commit; I commit and push myself.
- Ask me only before: adding a package outside the approved list, changing anything in `backend/`, or deleting files.
- If the backend does not give what a screen needs, do not invent it and do not change the backend. Build the screen
  with what exists and list the gap in your report under "Backend gaps". Gaps already known are in "Backend gaps
  (later)" at the end of `FRONTEND_PLAN.md`; report only new ones.
- While working, run only the tests you add or change. At the end of the step run `npm run lint`, `npm test` and
  `npm run build` once, all from `frontend/`.
- End every step with a short report: what was built, files added or changed, tests, backend gaps, anything I must do
  by hand (for example an env value).

## Stack (approved packages)
- `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `react-router` (v7, library mode).
- `tailwindcss` v4 with `@tailwindcss/vite`; shadcn/ui (copied into `src/components/ui`, plus what its CLI installs:
  Radix packages, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `sonner`, `recharts` for
  `chart`, `react-day-picker` for `calendar`, `cmdk` for `command`, `embla-carousel-react` for `carousel`).
- `@tanstack/react-query`, `@tanstack/react-table`, `zustand`, `axios`.
- `react-hook-form`, `zod`, `@hookform/resolvers`.
- `i18next`, `react-i18next`, `date-fns`.
- `socket.io-client`, `@react-oauth/google`, `browser-image-compression`, `@fontsource/hind-siliguri`.
- Dev: `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `msw`,
  `eslint` (Vite's React config), `prettier`.
- JavaScript with JSX, ESM. No TypeScript. Use JSDoc only where a shape is not obvious.

## Folder layout
```
frontend/src/
  main.jsx, App.jsx            app, providers, router
  routes/                      route table, guards (RequireAuth, RequireRole, RequirePermission)
  layouts/                     PublicLayout, AppLayout (buyer, farmer, general user), StaffLayout (admin, logistics)
  lib/                         api.js (axios), queryClient.js, socket.js, format.js, errors.js, constants.js
                               (ROLES, PERMISSIONS), utils.js (cn)
  stores/                      authStore.js, uiStore.js (zustand)
  i18n/                        index.js, bn.json, en.json
  components/ui/               shadcn components (generated; edit only for theme)
  components/common/           shared app components (Money, Quantity, DateTime, StatusBadge, EmptyState, ...)
  features/<module>/           api.js (query and mutation hooks), components/, pages/, schemas.js (zod)
  test/                        setup.js, msw handlers
```
Module folders: `auth`, `account`, `notifications`, `applications`, `browse`, `listings`, `chat`, `reports`, `orders`,
`checkout`, `fulfilment`, `complaints`, `payouts`, `demand`, `prices`, `support`, `dashboards`, `admin`, `logistics`.
File names: components and pages in PascalCase (`OrderDetailPage.jsx`), everything else camelCase.

## API rules
- One axios instance in `lib/api.js`, base URL `/api/v1` (Vite proxies `/api` to the backend in development;
  `VITE_API_URL` sets it in production). `withCredentials: true` so the refresh cookie is sent. The socket uses
  `VITE_SOCKET_URL` (empty = same origin).
- Success responses are `{ success, message, payload }`; the client returns `payload`. Errors are
  `{ success: false, code, message, errors: [{ field, message }] }` and become an `ApiError` with `status`, `code`,
  `message` and `errors`.
- Role names are the backend's, from `ROLES` in `lib/constants.js`: `general_user`, `farmer`, `buyer`, `admin`,
  `logistics_operator`. Never write a role as a string in a component, and never use "logistics" as a role (it is a
  permission).
- Paged lists: `payload = { items, pagination: { page, limit, total, total_pages } }`. Keep `page` in the URL query
  string.
- Cursor lists (notifications, chat messages, order history, stock movements, admin transcript):
  `payload = { items, next_cursor }`. `next_cursor` is the id of the last item, or `null` when there is no more; send
  it back as `cursor`. Ids are bigint text: always strings, never `Number`. Messages arrive newest first; reverse them
  for display. Use `useInfiniteQuery` and a "Load more" button.
- Every request and mutation lives in a hook in `features/<module>/api.js` (`useOrder(id)`, `useAcceptOrder()`).
  Pages never call axios directly. Query keys are arrays starting with the module: `['orders', 'detail', id]`.
- After a mutation, invalidate the affected keys; never patch money or status into the cache by hand.
- Access token: kept in memory in `authStore` only, never in localStorage. On app start, call `POST /auth/refresh`
  once, then `GET /users/me` (the refresh payload has no permissions or profiles).
- Refresh rule: refresh only when the response is 401 with `code === 'UNAUTHENTICATED'` and the request URL is not
  under `/auth/`. Parallel requests share one refresh promise; the failed request is retried once. A wrong password
  (`INVALID_CREDENTIALS`) or a failed refresh (`INVALID_REFRESH_TOKEN`) never triggers a refresh. If the refresh
  itself answers 401, clear the store and go to `/login`. If the refresh fails with a network error or 5xx, keep the
  session and show the error: never log the user out because the network failed (at app start show a "cannot reach the
  server" screen with a Retry button, not the login page).
- Logout in one tab logs out all tabs (BroadcastChannel).
- Retry only network errors and 5xx, at most twice; never retry a mutation.
- Show error text from `i18n` `errors.<CODE>` when it exists, otherwise the server `message`.

### Error codes and what the screen does
Status alone is not enough: 403 and 409 each carry several meanings. Decide by `code` first, then by status.

| Status, code | What the user sees |
|---|---|
| 401 `UNAUTHENTICATED` | Refresh once, retry; if refresh fails, `/login?next=` |
| 401 `INVALID_CREDENTIALS` | Login form error, no refresh |
| 401 `INVALID_REFRESH_TOKEN` | At start: anonymous, show the landing or login page quietly. After start: back to `/login` |
| 403 `EMAIL_NOT_VERIFIED` | Login form: "verify your email" with a resend button |
| 403 `ACCOUNT_BANNED`, `ACCOUNT_DEACTIVATED` | Login form message; no retry |
| 403 `ACCOUNT_SUSPENDED` | Suspended banner in `AppLayout` and the `/account/suspended` page; commercial buttons disabled; reading still works |
| 403 `FORBIDDEN` | `ForbiddenState` ("no permission") |
| 403 `ORIGIN_NOT_ALLOWED` | Page-level error "cannot sign in from this address" (a setup problem, tell me in the report) |
| 404 any `*_NOT_FOUND`, `NOT_FOUND` | `NotFoundState` (another user's record is also 404) |
| 409 `GOOGLE_ACCOUNT_MISMATCH` | Login form message |
| 409 `STOCK_UNAVAILABLE`, `LISTING_NOT_AVAILABLE`, other state conflicts | The server message in the dialog or a toast; refetch the record |
| 409 `PAYMENT_IN_PROGRESS` | Go to the checkout, which resumes the open attempt |
| 409 `POLICY_VERSION_MISMATCH` | Refetch the policies, ask the user to read and tick again |
| 409 `PAYMENT_MISMATCH` | Result page: "the payment did not match, we are checking, contact support" |
| 409 `CONCURRENT_UPDATE` | "It changed at the same time" toast, refetch, user tries again |
| 422 `VALIDATION_FAILED` | Field errors on the form (`errors[].field`); unknown fields as a form-level alert |
| 422 `REPORT_TOO_LARGE` | "Choose a shorter date range" |
| 429 `RATE_LIMITED` | "Too many tries, wait a moment"; disable the button for a few seconds |
| 503 `PAYMENT_GATEWAY_UNAVAILABLE`, `PAYMENT_GATEWAY_OFF` | Checkout: "Payments are not available now, try later"; no pay button |
| other 5xx, network error | `ErrorState` with Retry ("No internet connection. Try again." for network) |

## Money, quantity, time
- Money arrives as strings (`"1250.50"`). Never add, subtract or multiply money in the frontend; show what the server
  sends. Format with `formatMoney()` in `lib/format.js` (`৳১,২৫০.৫০` in Bengali, `৳1,250.50` in English).
- Charts may convert a server number with `Number()` only to draw it; any number shown as text still uses the string.
- Every quantity and price shows its unit (`৳৪৫ / কেজি`, `১২০ কেজি`). Names come as `name_bn` and `name_en`; show the
  one for the current language with `pickName()`.
- Instants are UTC ISO strings; show them in Asia/Dhaka with `formatDateTime()`. Date-only values (`YYYY-MM-DD`) are
  shown as they are, with no time-zone change. "Today" for date inputs is today in Dhaka.
- Send money and quantities as strings, exactly as typed after validation.

## UI rules
- Mobile first. Design at 360 px wide, then add `md:` and `lg:` layouts. Touch targets at least 44 px.
- Use shadcn components and the shared components in `components/common`. No other UI kit, no inline styles,
  no hard-coded colours: use the theme tokens from `DESIGN.md`.
- Every text the user sees goes through `t()`. Add each key to both `bn.json` and `en.json` in the same step. Bengali is
  the default language.
- Loading and feedback:

| Situation | Show |
|---|---|
| Submit button, login, register | Spinner inside the button, button disabled |
| First load of a page | Page skeleton |
| Listing grid, cards | Card skeletons |
| Dashboard cards and charts | Skeleton cards |
| Tables | Table skeleton rows |
| File upload | Progress bar per file, with retry on failure |
| Background refetch | Thin bar at the top of the page (`useIsFetching`), never a skeleton over existing data |
| Optimistic | Only: mark notification read, mark all read, chat message pending state, photo order |

- Never optimistic for orders, payments, refunds, payouts, stock or any status change: wait for the server.
- Every list has an empty state and every page an error state with a retry button.
- Destructive or money actions (cancel, reject, refund, payout, remove) open a confirm dialog that says what happens.
- Forms: react-hook-form with a zod schema in `features/<module>/schemas.js`. Validate on submit, then on change.
  The server stays the authority; its 422 field errors are shown on the same fields.
- Role and permission checks in the UI only hide things; the server enforces them. Never trust them for safety.

## Security
- Never put tokens, account numbers or card numbers in URLs, localStorage, logs or error reports.
- Never render server HTML with `dangerouslySetInnerHTML`. The invoice download opens the server's HTML in a new tab
  from a blob.
- Full payout account numbers (admin reveal) stay in component state only, are cleared when the dialog closes,
  and are never cached by React Query (`gcTime: 0`).
- Files: check type and size on the client before upload. `FileUploader` takes its limits as props. Farmers read the
  listing photo limits from `GET /listing-upload-rules` (farmer role only); applications and other uploads use
  jpeg, png or webp up to 5 MB unless a step says otherwise (the server checks the real limit and its message is
  shown).

## Tests
- Vitest + Testing Library + MSW. Test logic, not looks: `lib/format.js`, the API client (refresh and retry), guards,
  zod schemas, and the main path of each step's most important form. No snapshot tests.
- Tests never call the real backend.

## Done means
- The step's screens work against the running backend (`npm run dev` in `backend/` and in `frontend/`).
- Bengali and English both complete for the new screens; 360 px and desktop both look right.
- `npm run lint`, `npm test` and `npm run build` pass.
