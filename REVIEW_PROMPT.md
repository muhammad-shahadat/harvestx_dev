Review the frontend plan before any frontend code is written. Do not write code and do not change any file except
the review file at the end.

Files to review: `FRONTEND_PLAN.md`, `frontend/CLAUDE.md`, `frontend/DESIGN.md`, `plan_steps/fe-step-01.md` to
`fe-step-21.md`. Check them against the real backend in `backend/` (routes, validators, controllers, services,
`src/config/env.js`, socket setup). Do not load `API_PLAN.md` whole; grep it when needed. Never open any `.env` file.

Answer these, each with the file and line in the backend that proves it:
1. Login, Google login and refresh: exact response payload (token field name, is the user returned too).
2. Refresh cookie: name, path, `httpOnly`, `secure`, `sameSite`; the allowed-origin variable name and how the Origin
   check works. Will the Vite proxy setup in section 2 of the plan work locally? What must change for a frontend on a
   different domain (Render static site)?
3. Paged list payload shape and cursor list shape (which field holds the next cursor).
4. Socket.io: how the token is sent in the handshake, and the payload of `message.created` and
   `notification.created`.
5. Each dashboard payload (`/dashboards/farmer`, `buyer`, `admin`, `logistics`, `general`): list the fields, and say
   which charts in the plan are possible with them and which need a new backend field.
6. Start-payment response fields (`POST /orders/:id/payments`) and verify response; is there anything the
   `/pay/:merchantRef` page lacks (amount, order number)?
7. All notification `type` values the backend creates, with their `params`.
8. `GET /orders/:id`: does it return what the order action panel needs (`status`, `payment_status`,
   `delivery_status`, `acceptance_status`, `inspection_ends_at`, pending change proposal, pending quantity
   adjustment id, current snapshot version)? List what is missing.
9. Any endpoint where the plan's screen asks for a field or filter the validator does not accept.
10. Anything in `frontend/CLAUDE.md` that conflicts with how the backend works.

Then give your view on: the build order (is anything needed before the step that uses it?), steps that are too big
for one Sonnet session, and anything missing for a production-quality frontend.

Write the result to `FRONTEND_PLAN_REVIEW.md` with three parts: "Facts" (answers 1 to 10), "Problems in the plan"
(each with severity high, medium or low and a one-line fix), and "Backend gaps" (backend changes the frontend
needs). Keep it under 400 lines. Then give me a five-line summary.
