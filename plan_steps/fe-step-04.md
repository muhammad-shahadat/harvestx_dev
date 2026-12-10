# FE-Step 4: Landing and authentication

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 3, 6 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/` | Public | — | Landing: what HarvestX is (farmers sell by district, buyers order in bulk, delivery handled), three steps, two calls to action (register as farmer / as buyer both go to `/register`), language switch. Logged-in users are redirected home. |
| `/register` | Public | `POST /auth/register` | Name, email, mobile, password (strength hint), confirm; agree to terms checkbox. Success screen always says "check your email" (the server gives the same answer for existing emails). |
| `/verify-email?token=` | Public | `POST /auth/verify-email`, `POST /auth/verify-email/resend` | Auto-submits the token; success → login button; expired → resend form. |
| `/login` | Public | `POST /auth/login`, `POST /auth/google` | Email and password with spinner button; Google button (`@react-oauth/google`, ID token sent to the server); "forgot password" link; messages by code: `INVALID_CREDENTIALS`, `EMAIL_NOT_VERIFIED` (with resend), `ACCOUNT_BANNED`, `ACCOUNT_DEACTIVATED`, `GOOGLE_ACCOUNT_MISMATCH`, `RATE_LIMITED`; after login call `GET /users/me`, then go to `next` or home by role. |
| `/forgot-password` | Public | `POST /auth/forgot-password` | Same success text for every email. |
| `/reset-password?token=` | Public | `POST /auth/reset-password` | New password twice; success → login (all sessions were revoked). |
| avatar menu → Log out | Any | `POST /auth/logout` | Clear store, disconnect socket, clear query cache, broadcast to the other tabs, go to `/login`. |

Tests: login form validation and the server message for each login error code; register success screen; `next`
redirect after login; logout clears the query cache and broadcasts.

Check by hand (local): register → email link → verify → login → refresh the browser (still logged in) → log out; log
out in one tab and see the second tab go to `/login`. Testing on a deployed site waits for my deployment decision
(section 8): first test there is log in, reload, still logged in.
