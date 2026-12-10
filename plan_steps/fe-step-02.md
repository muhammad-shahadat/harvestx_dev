# FE-Step 2: API client, auth store, query client, socket base

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: none (no screens in this step).

Build:
- `lib/constants.js`: `ROLES` (`general_user`, `farmer`, `buyer`, `admin`, `logistics_operator`) and `PERMISSIONS`
  (`approvals`, `listing_moderation`, `reports`, `refunds`, `payouts`, `price_entries`, `master_data`, `settings`,
  `reconciliation`, `logistics`, `user_management`, `audit_view`), values exactly as in `backend/src/config/staff.js`.
- `lib/api.js`: axios instance (`baseURL` from `VITE_API_URL` or `/api/v1`, `withCredentials: true`, timeout 20 s).
  Request interceptor adds `Authorization: Bearer <token>`. Response interceptor unwraps `payload` and turns errors
  into `ApiError` (`lib/errors.js`; a network failure or timeout is an `ApiError` with `status: 0` and code
  `NETWORK_ERROR`). Refresh rule: only when `status === 401` and `code === 'UNAUTHENTICATED'` and the request URL is
  not under `/auth/`: run one shared `POST /auth/refresh` (a bare axios call, so it cannot recurse), store the new
  token, retry the request once. A refresh that answers 401 clears the session and goes to `/login`; a refresh that
  fails on the network or with 5xx rejects the original request and keeps the session. Upload helper with
  `onUploadProgress`. Blob helper for downloads. Export `refreshSession()` for the socket and the bootstrap.
- `lib/queryClient.js`: defaults from `frontend/CLAUDE.md` (no retry on 4xx, at most 2 on network and 5xx, no
  mutation retry, `staleTime` 30 s, refetch on window focus).
- `stores/authStore.js` (status `loading`, `authenticated`, `anonymous`, `unreachable`), `stores/uiStore.js` as in
  section 2. `features/auth/api.js`: `useMe()`, `bootstrapSession()` (refresh → `GET /users/me`; 401 → anonymous;
  network error or 5xx → `unreachable` without touching a stored session; a Retry action runs it again).
- Multi-tab logout in `lib/sessionChannel.js`: `broadcastLogout()` and a listener that clears the store, the query
  cache and the socket and goes to `/login`. BroadcastChannel first; where it is missing, a `storage` event on a key
  that holds only a timestamp.
- `lib/socket.js`: `auth` as a callback that returns the current token each time; connect after login to
  `VITE_SOCKET_URL` or the same origin; on `disconnect` and on `connect_error` with `err.data.code ===
  'UNAUTHENTICATED'` run `refreshSession()` and then reconnect; disconnect on logout; listeners are added in later
  steps. If refresh fails with 401, stay disconnected (the session is over).
- `lib/errors.js`: `getErrorMessage(err, t)`: `errors.<code>` key, else server message, else a generic one;
  `applyFieldErrors(err, setError)` for react-hook-form (`errors[].field`); `errorScreen(err)` returns which screen or
  reaction applies, by code then status, following the table "Error codes and what the screen does" in
  `frontend/CLAUDE.md`. Add an `errors.<CODE>` text, Bengali and English, for every code in that table, plus
  `NETWORK_ERROR` and a generic fallback.
- Write the login and refresh payload, the error body and the two list shapes as JSDoc at the top of `lib/api.js`
  (copy from `frontend/API_NOTES.md`; check the controller if anything looks different and tell me).

Endpoints: `POST /auth/refresh`, `GET /users/me`.

Tests (MSW): payload unwrapped; error shape becomes `ApiError`; two parallel `UNAUTHENTICATED` 401s cause one refresh
and both retry; a 401 `INVALID_CREDENTIALS` from `/auth/login` does not refresh; a 401 `INVALID_REFRESH_TOKEN` from
refresh clears the store once without a loop; a network error during refresh keeps the session; bootstrap with a
network error ends as `unreachable` and clears nothing; socket `auth` callback returns the newest token; a logout
broadcast clears another tab's store (mock the channel); 422 field errors map onto a form; no retry on 404;
`errorScreen` returns the right result for every row of the table.
