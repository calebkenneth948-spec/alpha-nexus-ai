# Verification results

Verified on 5 December 2026, India Standard Time.

| Check | Observed outcome |
| --- | --- |
| Historical imports | 60 instrument records, 59 quotable instruments and 92,386 valid daily candles in the verified preview. The archive displays the 30 April 2021 session and labels it Historical EOD. |
| FastAPI integration tests | 10 passed in 3.659 seconds. Covered archive data and audit trail, authentication and authorisation, cross-site mutation guard, no-lookahead entry calculation, next-session fills, saved screens, threshold alerts, CSV/XLSX/PDF export, portfolio and paper isolation, provider encryption and stale signal suppression, forward tracking, walk-forward model and WebSocket origin. |
| Production frontend build | TypeScript check and Vite build passed. The build groups the charting library separately. Vite emitted non-blocking notices about dependency-level lucide-react directives. |
| Chromium acceptance | Seven scenario groups passed at 1440 px desktop and 390 px mobile. Covered index selection, chart ranges/overlays and fullscreen, global search, stock research, model lab, scanner/Excel export, built-in and no-code backtests, account registration, portfolios, paper, threshold alerts, research assistant, derivative payoff, risk, data status and official RSS. No uncaught page exceptions. |
| Official news | SEBI and RBI RSS both returned items. The server held 40 deduplicated source links and displayed source status. |
| Compose and Docker | Compose config validated. The multi-stage image built using a mounted Cloud CA for package downloads. The final unprivileged, network-isolated container loaded all 60 instruments and returned HTTP 200 for health and the frontend. |
| Upstox | The documented authenticated path, encrypted credential storage, current/stale states and failure handling were exercised with isolated fixtures. No real authorised user credential was supplied for an end-to-end brokerage test. |
| Cloud preview | The service listened on 0.0.0.0:3000, returned HTTP 200 locally and was associated with the managed owner-only portal. Unauthenticated portal checks returned 401, as expected. |

The automated API fixtures generate synthetic price sequences only within an isolated temporary test database. Browser and container smoke checks used the attributed historical archive. SQL and client tests do not constitute an external security audit.

## Zerodha preview update

On 7 December 2026 IST the build and 12 API integration tests passed. The Zerodha tests exercised state validation, replay protection, encrypted credentials, callback parameters, daily sync, stale signal suppression, private WebSocket subscription, quote parsing and heartbeat handling using isolated upstream fixtures. The shared Cloud desktop opened the historical market preview and Zerodha setup. Chromium also rendered a minute chart and updated the watchlist from an isolated stream fixture. A live Zerodha session requires an authorised Kite Connect app and market-data plan.
