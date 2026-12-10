# FE-Step 23: Admin shell, dashboard, users, staff, audit

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 1, 5, 6 and 8.

Screens (all in `StaffLayout`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin` | Admin | `GET /dashboards/admin` | Replaces the temporary redirect. Only the sections the server returns (it returns those the admin has a permission for); stat cards linking to queues; bar chart of queue sizes and of aggregation pools by status. No orders chart (the payload has no orders section). |
| `/admin/users` | Admin(user_management) | `GET /admin/users` | `DataTable`: name, email, role, status, joined; filters role, status, search (`q`). |
| `/admin/users/:id` | Admin(user_management) | `GET /admin/users/:id`, `POST /admin/users/:id/suspend`, `POST /admin/users/:id/ban`, `POST /admin/users/:id/reinstate`, `POST /admin/users/:id/withdraw-verification` | Profile, mobile, restrictions history; actions with `ReasonDialog`; withdraw verification needs `approvals` (hide otherwise). |
| `/admin/staff` | Admin(user_management) | `GET /admin/staff`, `POST /admin/staff`, `PUT /admin/staff/:id/permissions`, `POST /admin/staff/:id/deactivate`, `POST /admin/staff/:id/reactivate` | Table; create staff (name, email, role `admin` or `logistics_operator`, permissions checkboxes); edit permissions; deactivate (not yourself). |
| `/admin/audit` | Admin(audit_view) | `GET /admin/audit-entries` | Table with filters actor (`actor_id`), `entity_type`, `entity_id`, `action`, date range (`from`, `to`); row opens a sheet with before and after values. |

Tests: sidebar hides items without the permission; staff permission form sends the full set; the dashboard renders
only the sections present in the payload.
