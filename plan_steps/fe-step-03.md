# FE-Step 3: Layouts, guards, shared components

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 3, 5, 6, 8 and 10.

Build:
- Guards in `routes/`, using `ROLES` and `PERMISSIONS`: `RequireAuth` (spinner while `loading`, `ServerUnreachableState`
  when `unreachable`, `/login?next=` when anonymous), `RequireRole`, `RequirePermission` (shows `ForbiddenState`),
  `RedirectByRole` for `/` and for roles sent to the wrong page (`general_user` → `/home`, `farmer` → `/farmer`,
  `buyer` → `/buyer`, `admin` → `/admin`, `logistics_operator` → `/logistics`).
- Router with lazy routes per module, `NotFoundPage`, error boundary page.
- `PublicLayout`, `AppLayout` (top bar, bottom tabs on mobile, sidebar from `lg`, tabs per role from `DESIGN.md`
  section 8), `StaffLayout` (shadcn sidebar; items filtered by permission; groups Overview, People, Listings,
  Communication, Orders and money, Catalogue and settings, Logistics). `TopProgressBar` and `Toaster` in all layouts.
  `SuspendedBanner` in `AppLayout` when `user.account_status` is `suspended`. `ThemeToggle` (already built, in `components/common`) goes in the top bar of `AppLayout` and `StaffLayout`, next to `LanguageSwitch`.
- Every shared component in `DESIGN.md` section 5, except `ThemeToggle` (already built), `NotificationBell` (step 5), `FileUploader` (step 5) and
  `PhotoGallery` (step 7). Add them to `/dev/ui`. `FileUploader` and `PhotoGallery` get limits and data as props.
- `LanguageSwitch` saves to `uiStore` and, when logged in, calls `PATCH /users/me` with `preferred_language`.

Endpoints: `PATCH /users/me`.

Tests: guards redirect correctly for anonymous, wrong role, missing permission; `RedirectByRole` returns the right path
for each of the five roles; `DataTable` turns into cards below `md` (render test with a mocked `matchMedia`);
`Pagination` writes `page` to the URL; `ConfirmDialog` requires the reason when set.
