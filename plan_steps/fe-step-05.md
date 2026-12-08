# FE-Step 5: Account, notifications, applications, policies

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/home` | GU only | `GET /dashboards/general` | Other roles are redirected to their home. Welcome, application status card (none / pending / correction requested / rejected with reason), "Browse crops" and "Apply" buttons. |
| `/account` | Any | `GET /users/me`, `PATCH /users/me` | Profile form (name, mobile, language); role and status shown read-only; links to addresses, blocks, reports, applications, support, policies, log out. |
| `/account/suspended` | Any | `GET /users/me` | Explains a suspended account (you can look but not order, sell or chat); reason when known; support link appears when FE-Step 22 exists. Linked from `SuspendedBanner`. |
| `/account/addresses` | Any | `GET /users/me/addresses`, `POST /users/me/addresses`, `PATCH /users/me/addresses/:id`, `POST /users/me/addresses/:id/archive`, `GET /districts`, `GET /districts/:id/upazilas` | Cards with default badge; add and edit in a sheet with `LocationPicker`; archive with confirm. |
| `/notifications` | Any | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` | Cursor list ("Load more"), unread dot, text from the notification text map (below), click → mark read (optimistic) → go to the linked record. |
| top bar | Any | same | `NotificationBell` with the unread count; opens a sheet with the latest 10. Socket `notification.created` invalidates it and shows a toast. A notification of type `application.*` also refetches `GET /users/me` (the role may have changed). |
| `/apply` | GU | `GET /applications/me` | Choose farmer or buyer; shows the latest application if any. |
| `/apply/farmer` | GU | `POST /applications/farmer`, `GET /districts`, `GET /districts/:id/upazilas` | Stepper: personal and farm details → location → farmer card photos (front, back) with `FileUploader` → review and submit (multipart). Card number shown masked while typing is not needed; never echoed back. |
| `/apply/buyer` | GU | `POST /applications/buyer` | Business name, type, location, optional documents. |
| `/applications` | Any | `GET /applications/me` | History with status badge and reason; "Fix and resubmit" when correction is requested (opens the form prefilled from the latest row, minus documents). |
| `/policies` | Any | `GET /policies`, `GET /policies/:kind/:version` | Cancellation, adjustment and settlement texts in the current language, with version and date. |

Also build `FileUploader` (step 3 list) here: drag or pick, `capture="environment"` option, client type and size
checks, progress bar per file, retry, remove. Types, max size and max count come in as props. For applications use
jpeg, png, webp and 5 MB (the application files are `farmer_card_front` (required), `farmer_card_back`,
`trade_license`, `other`); `GET /listing-upload-rules` is for farmers only and is used in FE-Step 9. The server
checks the real limit; show its message.

Field names for the applications come from `backend/src/validators` for applications; follow them exactly. Approval
happens in FE-Step 6 (or Postman).

Notification text map (`notifications.<type>` in both languages, built here): one text for every type listed in
`frontend/API_NOTES.md` section 7, written from the `params` (money with `Money`, dates with `DateTime`, order number
as text, `reason` appended when present). A table-driven `notificationLink(n)` maps `entity_type` to a route (`order`
→ `/orders/:id`, `complaint` → `/complaints/:id`, `conversation` → `/chats/:id`, `role_application` →
`/applications`, `support_request` → `/support/:id`, `listing` → `/farmer/listings/:id`, `demand_offer` and
`demand_request` by role, `payout` → `/farmer/payouts`, `report` → `/account/reports`); an unknown `entity_type` goes
to `/notifications`; routes not built yet fall back to `/notifications` until their step exists. Unknown `type`: a
fallback text ("You have a new update") with the same link rule, never an empty row and never the raw code. Before
writing the map, grep `notifyUser|notifyStaff` in `backend/src` once to confirm the types and extras that
`API_NOTES.md` marks "NOT confirmed" (shipment, settlement, verification, account, listing), and list in the report
anything you could not confirm.

Tests: address form schema; application form step validation; notification click marks read and navigates; every
type in the map has a Bengali and an English text; an unknown type shows the fallback; `FileUploader` refuses a wrong
type and shows progress; `/home` redirects a farmer.
