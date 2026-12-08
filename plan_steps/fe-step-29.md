# FE-Step 29: Polish and release

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 1, 2 and 10.

Build:
- Go through every page at 360 px and desktop in both languages; fix overflow, long Bengali words, empty and error
  states.
- Script `npm run i18n:check` that fails when a key exists in one language file only.
- Lighthouse on `/browse`, `/listings/:id`, `/orders/:id`: fix anything under 90 for accessibility and best practices.
- Page titles per route (`document.title`), favicon, app icon.
- Production build settings for the deployment I chose in section 8: `VITE_API_URL` and `VITE_SOCKET_URL` as that
  option needs, and the SPA fallback (all routes serve `index.html`) for a Render static site. Write the chosen
  option's backend values into `frontend/README.md`.
- Short `frontend/README.md`: how to run, env values, folder layout.

Check by hand: the whole flow through the UI, as admin, farmer, buyer and logistics: register → apply → approve →
list → browse → order → accept → delivery plan → pay → pickup → delivery → accept → settlement → payout.
