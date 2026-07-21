<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Cursor Cloud specific instructions

Single Next.js 16 app (App Router, Turbopack) named `lunora-blinds`, package manager npm (Node 22). Commands live in `package.json` scripts: `npm run dev` (port 3000), `npm run build`, `npm run lint`. There is one service — the Next.js dev server.

Non-obvious notes:
- The API routes (`app/api/sheets`, `app/api/settings`, `app/api/quotes`) talk to Google Sheets and require secrets: `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `MASTER_SPREADSHEET_ID`, `QUOTES_SPREADSHEET_ID`. Without them these routes return errors, so the customer dropdowns and cloud settings load empty and saving/PDF-save fails — but all page UI and the quote price math still work locally. To test flows that don't need the cloud, seed state in the component temporarily.
- Business Settings (pricing terms and the blind-types list) are persisted as one JSON blob in the `App Settings` tab (cell A1) and cached in `localStorage` under `lunora_business_settings`. `blindTypes` lives inside that settings object; edits are cached to localStorage immediately but only pushed to the cloud when the user clicks "Save to Cloud & Sync" on `/settings`.
- The root `test-*.js` files are ad-hoc Google Sheets connectivity scripts (run with `node`, require the Google secrets), not an automated test suite — there is no test framework and no `test` script.
- `npm run lint` reports several pre-existing errors (`react-hooks/set-state-in-effect`, `react/no-unescaped-entities`) that exist across the original codebase; `npm run build` does not fail on them.
