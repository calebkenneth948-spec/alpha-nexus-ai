# Alpha Nexus AI

Indian equities research terminal with a React and TypeScript frontend, FastAPI service and a persistent SQLite database. “Historical EOD” is an attributed NSE research snapshot. “Broker EOD” uses separately authenticated Upstox daily candles. Paper orders replay recorded prices using virtual capital.

## Run locally

Use Python 3.12 and Node.js 24. The initial archive is optional and can be prepared from the source archives described in [Data sources](docs/data-sources.md).

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
npm ci --prefix frontend
npm run build --prefix frontend
cp .env.example .env
uvicorn backend.main:app --env-file .env --host 127.0.0.1 --port 3000 --no-access-log
```

Open http://127.0.0.1:3000. For Zerodha, set a persistent Fernet key as described in `.env.example`, then restart the service. Sign in to Alpha Nexus and open **Data connections**. Copy the URL shown in the Zerodha panel into your Kite Connect app's redirect URL field. Save the app key and secret in the panel, then select **Connect Zerodha** to authorise on Kite. A Kite Connect subscription with market data is required. The **Live market** page subscribes to your personal watchlist and shows last traded prices, best bid/ask when available, completed minute candles and current ticks. **Sync daily candles** adds completed sessions to the instrument's chart, backtests and technical research. The historical overview and scanner retain their dated archive. Keep request logging off for the OAuth callback so query tokens stay out of access logs.

For a local development frontend with hot reload, leave the FastAPI server on port 3000 and run `npm run dev --prefix frontend`. The Vite server proxies API calls and WebSocket connections to FastAPI.

## Use the terminal

| Workspace | Workflow |
| --- | --- |
| Market | Select an index card or use the chart dropdown. Change the date span or daily, weekly or monthly aggregation. The Indicators menu controls SMA, volume and price levels. |
| Stock intelligence | Use the global search or open a scanner row. Compare instruments, examine evidence and OHLCV, evaluate the directional model or open a backtest. |
| Signals and scanner | Filter the dated universe, inspect consensus evidence and export results. Sign in to save screens or inspect broker-derived forward signal outcomes. |
| Backtesting and strategies | Choose dates and configurable costs. Add AND/OR rules with per-condition NOT, evaluate a test, review its trades and export. |
| Portfolio and risk | Record purchases and sales or import a six-column transaction CSV. Review weighted-average cost, source-dated marks, allocation and available risk estimates. Use the risk centre for trade sizing. |
| Paper trading | Start with ₹10,00,000 or set another amount before your first order. Submit market, limit or stop orders against historical candles after your chosen decision date. |
| Derivatives | Edit a manual expiry scenario and see payoff, bounded or unbounded risk and breakevens. |
| News and Alpha AI | Read original official releases or query the dated research archive through a rule-based assistant. |
| Price alerts | Save a threshold, then recheck it against the latest available closing mark. |
| Data connections | Investigate stale data, verify source availability and download the source bundle in the private cloud preview. |

Transaction CSV header and example row:

```csv
symbol,day,side,quantity,price,fee
RELIANCE,2021-04-29,Buy,1,2000,2
```

## Public deployment on Railway

Railway builds the root Dockerfile with `railway.toml`. Attach one persistent volume at `/var/lib/alpha` for account sessions, personal research records and encrypted brokerage settings. Set `PORT=3000`, `ALPHA_PREVIEW=0`, `ALPHA_OPEN_REGISTRATION=1`, `ALPHA_COOKIE_SECURE=1`, and set `ALPHA_PUBLIC_ORIGIN` to the exact HTTPS origin of the service. Store a generated Fernet key in `ALPHA_FERNET_KEY` as a Railway variable and keep it stable across deployments. `RAILWAY_RUN_UID=0` lets the launcher initialise the mounted directory before dropping to the container's non-root runtime user. The health route is `/api/health`.

Visitors can create an account from the public sign-in page. Market prices and research require sign-in. Set the Railway build variable `ALPHA_SEED_OPEN_EQUITIES=1` to include the attributed 2015–2021 equity archive in the image. Startup imports the archive into an empty candle table, including an existing database with users or broker data. Each user can authorise their own Zerodha feed and sync prices for personal use. To choose a specific initial archive, mount it and set `ALPHA_ARCHIVE` to its path. The public repository contains application code and public instrument metadata.

## Deploy privately

The Dockerfile builds the frontend and runs the service as an unprivileged user. Compose publishes only to local port 3000 and persists its SQLite state. Place the service behind a TLS reverse proxy for remote use. Forward the public host, use the exact HTTPS origin in `ALPHA_PUBLIC_ORIGIN` and preserve WebSocket upgrades. Set `ALPHA_PREVIEW=0`, `ALPHA_OPEN_REGISTRATION=0` and `ALPHA_COOKIE_SECURE=1` in remote deployments. The sample local-mode `.env.example` selects different values so initial exploration works over localhost.

```sh
docker compose up -d --build
docker compose exec -it terminal python -m backend.admin create-user researcher@example.com
```

To load the optional archive into the persistent Compose volume for a fresh database, run these commands after creating it locally:

```sh
chmod 644 ./data/archive.json.gz
docker compose cp ./data/archive.json.gz terminal:/var/lib/alpha/archive.json.gz
docker compose restart terminal
```

For a direct installation, use the same `python -m backend.admin create-user` command. Add `--role admin` for an account authorised to review `GET /api/admin/audit`. An online database snapshot can be created with `python -m backend.admin backup /private/backup/terminal.sqlite3`. Preserve the Fernet key separately and restrict access to both backup and database. Restore while the service is stopped using the target runtime’s private data directory. Configure a supervised single worker while using SQLite and the in-process scheduler.

A managed build environment may require its organisation CA at image build or runtime. Mount that CA as a BuildKit secret and point `PIP_CERT` and `NODE_EXTRA_CA_CERTS` to it for the respective install steps. For runtime HTTP requests, provide the authorised CA bundle via `SSL_CERT_FILE`.

## Verification and documentation

```sh
python -m unittest discover -s tests -p 'test_*.py' -v
# Install Playwright separately and use an isolated preview server with the research archive.
python -m pip install playwright
ALPHA_TEST_ORIGIN=http://127.0.0.1:3001 python tests/browser_smoke.py
```

- [Data sources and activation](docs/data-sources.md)
- [Strategy, model and execution methodology](docs/methodology.md)
- [Implemented scope and limitations](docs/scope.md)
- [Actual test results](docs/test-results.md)
- [SQLite schema](backend/schema.sql)

Charting uses TradingView Lightweight Charts. Inter, Space Grotesk and IBM Plex Mono are distributed under their included SIL Open Font License files.
