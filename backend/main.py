import asyncio
import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

from websockets.asyncio.client import connect as connect_websocket

from fastapi import Depends, FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import analytics as a
from . import kite
from . import providers as p
from . import store as s

PREVIEW = os.getenv("ALPHA_PREVIEW", "0") == "1"
OPEN_REGISTRATION = os.getenv("ALPHA_OPEN_REGISTRATION", "1" if PREVIEW else "0") == "1"
COOKIE_SECURE = os.getenv("ALPHA_COOKIE_SECURE", "0" if PREVIEW else "1") == "1"
SESSION_SECONDS = 12 * 3600
REFRESH_MINUTES = max(0, int(os.getenv("ALPHA_UPSTOX_REFRESH_MINUTES", "30")))
SESSION = "alpha_session"
BROKER_SOURCES = {"upstox": "Upstox · Daily historical API", "kite": "Zerodha Kite Connect · Daily historical API"}
BROKER_DOCS = {"upstox": "https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/",
               "kite": "https://kite.trade/docs/connect/v3/historical/"}
ACTIVE_KITE_STREAMS = set()
FEATURED = ["NIFTY50", "BANKNIFTY", "NIFTYIT", "INDIAVIX"]
TICKER = FEATURED + ["RELIANCE", "TCS", "HDFCBANK", "INFY"]
SECTORS = ["BANKNIFTY", "NIFTYIT", "NIFTYAUTO", "NIFTYPHARMA", "NIFTYFMCG", "NIFTYMETAL", "NIFTYENERGY"]
ARCHIVE_LINKS = {
    "Equity": "https://www.kaggle.com/datasets/rohanrao/nifty50-stock-market-data",
    "Index": "https://www.kaggle.com/datasets/debashis74017/stock-market-index-data-india-1990-2022",
}
news = {"items": [], "checks": {}, "checked": None}
limits = defaultdict(deque)


def refresh_news():
    checks, items = {}, {}
    for source, url in p.FEEDS.items():
        try:
            articles = p.fetch_feed(source, url)
        except Exception:
            checks[source] = "Failed connection"
            continue
        checks[source] = "Operational"
        for item in articles:
            key = re.sub(r"[^a-z0-9]", "", item["headline"].lower())
            items.setdefault(key, item)
    if items:
        news["items"] = sorted(items.values(), key=lambda item: item["published"] or "", reverse=True)
        news["checked"] = s.now()
    news["checks"] = checks


async def news_loop():
    while True:
        await asyncio.to_thread(refresh_news)
        await asyncio.sleep(300)


async def provider_loop():
    if not REFRESH_MINUTES:
        return
    while True:
        await asyncio.sleep(REFRESH_MINUTES * 60)
        with s.db() as conn:
            series = conn.execute(
                "SELECT user_id,symbol,encrypted_token FROM provider_series JOIN provider_settings USING(user_id) "
                "WHERE provider_series.source='upstox' ORDER BY provider_series.checked LIMIT 20"
            ).fetchall()
        for entry in series:
            try:
                await asyncio.to_thread(sync_series, entry["symbol"], entry["user_id"], entry["encrypted_token"])
            except HTTPException:
                continue
            await asyncio.sleep(1)


@asynccontextmanager
async def lifespan(app):
    s.init()
    tasks = [asyncio.create_task(news_loop()), asyncio.create_task(provider_loop())]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()


app = FastAPI(title="Alpha Nexus AI", version="1.0.0", lifespan=lifespan)

@app.exception_handler(kite.KiteError)
async def kite_error(request, error):
    return JSONResponse({"detail": str(error)}, status_code=error.status)



@app.middleware("http")
async def safeguards(request, call_next):
    if request.url.path.startswith("/api/") and request.method not in {"GET", "HEAD", "OPTIONS"}:
        if request.headers.get("x-alpha-request") != "1" or request.headers.get("sec-fetch-site") == "cross-site":
            return Response("Invalid request origin", status_code=403)
        try:
            if int(request.headers.get("content-length", "0")) > 1_000_000:
                return Response("Request exceeds size limit", status_code=413)
        except ValueError:
            return Response("Invalid content length", status_code=400)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"
    )
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    return response


def optional_user(request: Request):
    token = request.cookies.get(SESSION, "")
    if not token:
        return None
    with s.db() as conn:
        row = conn.execute(
            "SELECT users.id,email,role FROM users JOIN sessions ON users.id=sessions.user_id WHERE token_hash=? AND expires>?",
            (hashlib.sha256(token.encode()).hexdigest(), int(time.time())),
        ).fetchone()
        return dict(row) if row else None


def require_user(user=Depends(optional_user)):
    if user is None:
        raise HTTPException(401, "Sign in to save or modify your research workspace.")
    return user


def research_access(user=Depends(optional_user)):
    if not PREVIEW:
        return require_user(user)
    return user


def throttle(request, action, count, window):
    client = request.client.host if request.client else "unknown"
    key = (action, client)
    now = time.monotonic()
    if len(limits) > 2048:
        for stale in [k for k, v in limits.items() if not v or now - v[-1] > 900]:
            limits.pop(stale, None)
    records = limits[key]
    while records and now - records[0] > window:
        records.popleft()
    if len(records) >= count:
        raise HTTPException(429, "Too many attempts. Try again later.")
    records.append(now)


def issue_session(conn, response, user):
    token = secrets.token_urlsafe(32)
    conn.execute("DELETE FROM sessions WHERE expires<=?", (int(time.time()),))
    conn.execute("INSERT INTO sessions VALUES(?,?,?)",
                 (hashlib.sha256(token.encode()).hexdigest(), user, int(time.time()) + SESSION_SECONDS))
    response.set_cookie(SESSION, token, httponly=True, secure=COOKIE_SECURE, samesite="lax",
                        max_age=SESSION_SECONDS, path="/")
    return {"ok": True}


class Credentials(BaseModel):
    email: str = Field(max_length=180, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    password: str = Field(min_length=12, max_length=128)


@app.get("/api/admin/audit")
def admin_audit(user=Depends(require_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "An administrator role is required.")
    with s.db() as conn:
        return [dict(row) for row in conn.execute(
            "SELECT id,user_id,action,created FROM audit ORDER BY id DESC LIMIT 200"
        )]


@app.get("/api/health")
def health():
    with s.db() as conn:
        count = conn.execute("SELECT COUNT(*) FROM instruments").fetchone()[0]
    return {"status": "ok", "instruments": count}


@app.get("/api/session")
def get_session(user=Depends(optional_user)):
    return {"user": user, "registration": OPEN_REGISTRATION, "preview": PREVIEW}


@app.post("/api/register")
def register(body: Credentials, request: Request, response: Response):
    if not OPEN_REGISTRATION:
        raise HTTPException(403, "Account registration is disabled.")
    throttle(request, "register", 8, 300)
    password = s.digest(body.password)
    with s.db(True) as conn:
        if conn.execute("SELECT id FROM users WHERE email=?", (body.email,)).fetchone():
            raise HTTPException(409, "That email already has an account.")
        result = conn.execute("INSERT INTO users(email,password,created) VALUES(?,?,?)",
                              (body.email.lower(), password, s.now()))
        s.audit(conn, result.lastrowid, "register")
        return issue_session(conn, response, result.lastrowid)


@app.post("/api/login")
def login(body: Credentials, request: Request, response: Response):
    throttle(request, "login", 12, 300)
    with s.db() as conn:
        profile = conn.execute("SELECT id,password FROM users WHERE email=?", (body.email,)).fetchone()
    dummy = "0" * 32 + ":" + "0" * 128
    valid = s.verify(body.password, profile["password"] if profile else dummy)
    if not profile or not valid:
        raise HTTPException(401, "Incorrect email or password.")
    with s.db(True) as conn:
        s.audit(conn, profile["id"], "login")
        return issue_session(conn, response, profile["id"])


@app.post("/api/logout")
def logout(request: Request, response: Response):
    with s.db(True) as conn:
        token = request.cookies.get(SESSION, "")
        conn.execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(token.encode()).hexdigest(),))
    response.delete_cookie(SESSION, path="/", secure=COOKIE_SECURE)
    return {"ok": True}


def instrument(conn, symbol):
    row = conn.execute("SELECT * FROM instruments WHERE symbol=?", (symbol.upper(),)).fetchone()
    if row is None:
        raise HTTPException(404, "Instrument unavailable in this research universe.")
    return row


def quote(meta, bars, source=None):
    if len(bars) < 2:
        return None
    last, before = bars[-1], bars[-2]
    return {"symbol": meta["symbol"], "name": meta["name"], "sector": meta["sector"], "kind": meta["kind"],
            "price": last["close"], "change": round(last["close"] - before["close"], 2),
            "pct": round((last["close"] / before["close"] - 1) * 100, 2), "day": last["day"],
            "volume": last["volume"], "open": last["open"], "high": last["high"], "low": last["low"],
            "spark": [bar["close"] for bar in bars[-22:]], "source": source or meta["source"]}


@lru_cache(maxsize=1)
def market_snapshot():
    universe = []
    with s.db(True) as conn:
        for meta in conn.execute("SELECT * FROM instruments ORDER BY symbol").fetchall():
            bars = s.bars(conn, meta["symbol"])[-360:]
            mark = quote(meta, bars)
            if not mark:
                continue
            mark["signal"] = a.research(bars)
            mark["high52"] = max(bar["high"] for bar in bars[-252:])
            mark["low52"] = min(bar["low"] for bar in bars[-252:])
            universe.append(mark)
            signal = mark["signal"]
            if signal and mark["kind"] == "Equity":
                conn.execute("INSERT OR IGNORE INTO signal_log VALUES(?,?,?,?,?,?)",
                             (mark["symbol"], mark["day"], a.VERSION, "archive", s.now(), json.dumps(signal)))
    return universe


def expected_session():
    current = datetime.now(p.IST)
    cutoff = current.date()
    if (current.hour, current.minute) < (15, 35):
        cutoff -= timedelta(days=1)
    while cutoff.weekday() > 4:
        cutoff -= timedelta(days=1)
    return cutoff.isoformat()


def broker_market(user_id):
    result = []
    with s.db() as conn:
        rows = conn.execute(
            "SELECT i.*,ps.state AS series_state, ps.source AS broker_source FROM instruments i "
            "JOIN provider_series ps ON i.symbol=ps.symbol WHERE ps.user_id=?", (user_id,)
        ).fetchall()
        for meta in rows:
            candles = conn.execute(f"SELECT {s.COLUMNS} FROM provider_candles WHERE user_id=? AND symbol=? ORDER BY day",
                                   (user_id, meta["symbol"])).fetchall()
            mark = quote(meta, candles, BROKER_SOURCES[meta["broker_source"]])
            if mark:
                latest = meta["series_state"] == "Operational" and mark["day"] >= expected_session()
                mark.update(signal=a.research(candles[-360:]) if latest else None, fresh=latest,
                            high52=max(x["high"] for x in candles[-252:]), low52=min(x["low"] for x in candles[-252:]))
                result.append(mark)
    return result


@app.get("/api/market")
def market(user=Depends(research_access), mode: str = "archive"):
    if mode not in {"archive", "broker", "auto"}:
        raise HTTPException(422, "Unknown market data view.")
    if mode == "auto":
        mode = "broker" if user and not market_snapshot() else "archive"
    if mode == "broker" and not user:
        raise HTTPException(401, "Sign in to view your broker research data.")
    universe = broker_market(user["id"]) if mode == "broker" else market_snapshot()
    with s.db() as conn:
        catalog = [dict(row) for row in conn.execute("SELECT symbol,name,sector,kind FROM instruments ORDER BY symbol")]
    by_symbol = {x["symbol"]: x for x in universe}
    equity = [x for x in universe if x["kind"] == "Equity"]
    day = max((x["day"] for x in universe), default=None)
    breadth = [x for x in equity if x["day"] == day]
    adv = sum(x["pct"] > 0 for x in breadth)
    decl = sum(x["pct"] < 0 for x in breadth)
    radar = sorted((x for x in breadth if x["signal"]), key=lambda x: x["signal"]["strength"], reverse=True)
    featured = [by_symbol[x] for x in FEATURED if x in by_symbol]
    if mode == "archive" and not featured:
        featured = [by_symbol[x] for x in TICKER if x in by_symbol][:4] or universe[:4]
    elif mode == "broker":
        featured += [x for x in universe if x["symbol"] not in FEATURED][:max(0, 4 - len(featured))]
    return {"ticker": [by_symbol[x] for x in TICKER if x in by_symbol],
            "featured": featured,
            "sectors": [by_symbol[x] for x in SECTORS if x in by_symbol], "universe": universe, "catalog": catalog, "data_mode": mode,
            "breadth": {"advances": adv, "declines": decl, "flat": len(breadth) - adv - decl},
            "radar": radar[:6], "day": day, "session": "Broker EOD" if mode == "broker" else "Historical EOD", "live": False,
            "status": ("Broker EOD" if any(x["fresh"] for x in universe) else "Stale broker EOD") if mode == "broker" and day
            else "Historical archive" if day else "Insufficient historical data"}


@app.get("/api/instruments/{symbol}")
def stock(symbol: str, user=Depends(research_access), mode: str = "auto"):
    with s.db() as conn:
        meta = instrument(conn, symbol)
        provider = conn.execute(
            "SELECT state,checked,source FROM provider_series WHERE user_id=? AND symbol=?", (user["id"], meta["symbol"])
        ).fetchone() if user and mode != "archive" else None
        saved = conn.execute("SELECT 1 FROM provider_candles WHERE user_id=? AND symbol=? LIMIT 1",
                             (user["id"], meta["symbol"])).fetchone() if provider else None
        bars = s.bars(conn, meta["symbol"], user["id"] if saved else None)
    source = BROKER_SOURCES[provider["source"]] if saved else meta["source"]
    fresh = bool(saved and provider and provider["state"] == "Operational" and bars and
                 bars[-1]["day"] >= expected_session())
    mode = "Broker EOD" if fresh else "Stale broker EOD" if saved else "Historical archive"
    return {"quote": quote(meta, bars, source), "instrument": dict(meta), "bars": [dict(x) for x in bars],
            "source": source, "url": BROKER_DOCS[provider["source"]] if saved else ARCHIVE_LINKS[meta["kind"]], "mode": mode, "fresh": fresh,
            "signal": None if saved and not fresh else a.research(bars[-360:]), "checked": provider["checked"] if saved else None}


@app.get("/api/signals")
def signals(user=Depends(research_access)):
    market_snapshot()
    with s.db() as conn:
        rows = conn.execute("SELECT * FROM signal_log ORDER BY day DESC,symbol").fetchall()
    return [{"symbol": row["symbol"], "day": row["day"], "created": row["created"], "mode": row["data_mode"],
             "signal": json.loads(row["payload"])} for row in rows]


def forward_outcome(conn, row, signal):
    issued = datetime.fromisoformat(row["created"]).astimezone(p.IST)
    first_day = issued.date()
    if (issued.hour, issued.minute) >= (9, 15):
        first_day += timedelta(days=1)
    future = conn.execute(
        f"SELECT {s.COLUMNS} FROM provider_candles WHERE user_id=? AND symbol=? AND day>? AND day>=? "
        "ORDER BY day LIMIT 18", (row["user_id"], row["symbol"], row["day"], first_day.isoformat())
    ).fetchall()
    return a.track_signal(signal, future)


@app.get("/api/signals/forward")
def forward_log(user=Depends(require_user)):
    with s.db() as conn:
        rows = conn.execute(
            "SELECT f.*, r.payload AS result FROM forward_signals f LEFT JOIN forward_results r "
            "USING(user_id,symbol,day,strategy_version) WHERE f.user_id=? ORDER BY f.day DESC,f.symbol LIMIT 1000",
            (user["id"],),
        ).fetchall()
        results = []
        for row in rows:
            signal = json.loads(row["payload"])
            outcome = json.loads(row["result"]) if row["result"] else forward_outcome(conn, row, signal)
            results.append({"symbol": row["symbol"], "day": row["day"], "created": row["created"],
                            "signal": signal, **outcome})
    return results


def research_source(conn, meta, user):
    if not user:
        return meta["source"]
    row = conn.execute("SELECT source FROM provider_series ps WHERE user_id=? AND symbol=? "
                       "AND EXISTS (SELECT 1 FROM provider_candles c WHERE c.user_id=ps.user_id AND c.symbol=ps.symbol)",
                       (user["id"], meta["symbol"])).fetchone()
    return BROKER_SOURCES[row["source"]] if row else meta["source"]


@app.post("/api/backtest")
def run_backtest(config: a.Backtest, request: Request, user=Depends(research_access)):
    throttle(request, "backtest", 40, 60)
    with s.db() as conn:
        meta = instrument(conn, config.symbol)
        bars = s.bars(conn, meta["symbol"], user["id"] if user else None)
        benchmark = bars if meta["symbol"] == "NIFTY50" else s.bars(conn, "NIFTY50", user["id"] if user else None)
        source = research_source(conn, meta, user)
    try:
        result = a.backtest(bars, config, benchmark)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    result.update({"symbol": meta["symbol"], "strategy": config.strategy, "generated": s.now(),
                   "source": source,
                   "settings": config.model_dump(mode="json")})
    return result


@app.get("/api/model/{symbol}")
def model(symbol: str, request: Request, user=Depends(research_access)):
    throttle(request, "model", 16, 60)
    with s.db() as conn:
        meta = instrument(conn, symbol)
        bars = s.bars(conn, meta["symbol"], user["id"] if user else None)
        source = research_source(conn, meta, user)
    try:
        result = a.model_research(bars)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return {**result, "source": source, "symbol": symbol}


@app.get("/api/news")
def get_news(user=Depends(research_access)):
    return news


class TokenInput(BaseModel):
    token: str = Field(min_length=15, max_length=4096)


@app.get("/api/status")
def status(user=Depends(research_access)):
    kite_connected = kite_status(user)["connected"]
    kite_state = "Kite session authorised" if kite_connected else "Requires Kite Connect market-data access"
    with s.db() as conn:
        row = conn.execute("SELECT state,checked FROM provider_settings WHERE user_id=?",
                           (user["id"],)).fetchone() if user else None
    return {"archive": market_snapshot()[0]["day"] if market_snapshot() else None,
            "upstox": row["state"] if row else "Requires API credentials", "checked": row["checked"] if row else None,
            "vault": bool(p.vault()), "feeds": news["checks"],
            "features": [
                ["Historical OHLCV, charts, scanners and consensus", "Operational" if market_snapshot() else "Insufficient historical data"],
                ["Backtesting, no-code rules and walk-forward model", "Operational"],
                ["Historical paper orders, portfolios and risk", "Operational"],
                ["RBI and SEBI RSS", "Operational" if news["items"] else "Failed connection"],
                ["Zerodha live quotes, best bid/ask and minute candles", kite_state],
                ["Zerodha daily historical bars and forward signal tracking", kite_state],
                ["Financial statements, options chains and ownership", "Requires licensed data"],
                ["Dhan, Angel One, FYERS and direct exchange feeds", "Under development"],
                ["Automatic paper orders and push delivery", "Under development"],
                ["Generative research assistant and unstructured news sentiment", "Under development"],
            ]}


@app.post("/api/provider")
def connect(body: TokenInput, request: Request, user=Depends(require_user)):
    throttle(request, "provider", 12, 60)
    cipher = p.vault()
    if not cipher:
        raise HTTPException(503, "Configure ALPHA_FERNET_KEY on the server before saving tokens.")
    encrypted = cipher.encrypt(body.token.strip().encode()).decode()
    with s.db(True) as conn:
        conn.execute("INSERT INTO provider_settings VALUES(?,?,?,NULL) ON CONFLICT(user_id) DO UPDATE SET "
                     "encrypted_token=excluded.encrypted_token,state=excluded.state,checked=NULL",
                     (user["id"], encrypted, "Configured · awaiting sync"))
        conn.execute("UPDATE provider_series SET state='Configured · awaiting sync' WHERE user_id=? AND source='upstox'", (user["id"],))
        s.audit(conn, user["id"], "upstox_credentials_saved")
    return {"ok": True}


def save_broker_history(conn, user_id, symbol, provider, bars, checked):
    previous = conn.execute("SELECT source FROM provider_series WHERE user_id=? AND symbol=?", (user_id, symbol)).fetchone()
    if previous and previous["source"] != provider:
        conn.execute("DELETE FROM provider_candles WHERE user_id=? AND symbol=?", (user_id, symbol))
    conn.execute("INSERT INTO provider_series(user_id,symbol,state,checked,source) VALUES(?,?,?,?,?) "
                 "ON CONFLICT(user_id,symbol) DO UPDATE SET state=excluded.state,checked=excluded.checked,source=excluded.source",
                 (user_id, symbol, "Operational", checked, provider))
    conn.executemany("INSERT OR REPLACE INTO provider_candles VALUES(?,?,?,?,?,?,?,?)",
                     [(user_id, symbol, *bar) for bar in bars])
    data = s.bars(conn, symbol, user_id)
    if data and data[-1]["day"] >= expected_session():
        signal = a.research(data[-360:])
        if signal:
            conn.execute("INSERT OR IGNORE INTO forward_signals VALUES(?,?,?,?,?,?)",
                         (user_id, symbol, signal["day"], a.VERSION, checked, json.dumps(signal)))
    pending = conn.execute(
        "SELECT f.* FROM forward_signals f LEFT JOIN forward_results r USING(user_id,symbol,day,strategy_version) "
        "WHERE f.user_id=? AND f.symbol=? AND r.payload IS NULL", (user_id, symbol)
    ).fetchall()
    for previous in pending:
        result = forward_outcome(conn, previous, json.loads(previous["payload"]))
        if result["outcome"] not in {"Watching entry", "Open"}:
            conn.execute("INSERT OR IGNORE INTO forward_results VALUES(?,?,?,?,?)",
                         (user_id, previous["symbol"], previous["day"], previous["strategy_version"], json.dumps(result)))


def sync_series(symbol, user_id, encrypted):
    with s.db() as conn:
        meta = instrument(conn, symbol)
    if not meta["provider_key"]:
        raise HTTPException(422, "Upstox mapping is unavailable for this archived instrument.")
    cipher = p.vault()
    if not cipher:
        raise HTTPException(409, "Configure the server's credential vault first.")
    try:
        bars = p.fetch_daily(meta["provider_key"], cipher.decrypt(encrypted.encode()).decode())
        error = False
    except Exception:
        error = True
    state = "Failed connection" if error else "Operational"
    with s.db(True) as conn:
        checked = s.now()
        updated = conn.execute("UPDATE provider_settings SET state=?,checked=? WHERE user_id=? AND encrypted_token=?",
                               (state, checked, user_id, encrypted))
        if not updated.rowcount:
            raise HTTPException(409, "Credentials changed during sync. Retry with the new connection.")
        if error:
            conn.execute("UPDATE provider_series SET state=?,checked=? WHERE user_id=? AND symbol=? AND source='upstox'",
                         (state, checked, user_id, meta["symbol"]))
        else:
            save_broker_history(conn, user_id, meta["symbol"], "upstox", bars, checked)
        s.audit(conn, user_id, "upstox_sync_failed" if error else "upstox_daily_sync")
    if error:
        raise HTTPException(502, "Upstox sync failed. Verify token expiry, permissions and the instrument mapping.")
    return {"ok": True, "bars": len(bars), "latest": max(x[0] for x in bars)}


@app.post("/api/provider/sync/{symbol}")
def sync(symbol: str, request: Request, user=Depends(require_user)):
    throttle(request, "provider", 12, 60)
    with s.db() as conn:
        configured = conn.execute("SELECT encrypted_token FROM provider_settings WHERE user_id=?", (user["id"],)).fetchone()
    if not configured:
        raise HTTPException(409, "Save an Upstox access token before syncing.")
    return sync_series(symbol, user["id"], configured["encrypted_token"])


def delete_broker_history(conn, user_id, source):
    conn.execute("DELETE FROM provider_candles WHERE user_id=? AND symbol IN "
                 "(SELECT symbol FROM provider_series WHERE user_id=? AND source=?)", (user_id, user_id, source))
    conn.execute("DELETE FROM provider_series WHERE user_id=? AND source=?", (user_id, source))


@app.delete("/api/provider")
def disconnect(user=Depends(require_user)):
    with s.db(True) as conn:
        conn.execute("DELETE FROM provider_settings WHERE user_id=?", (user["id"],))
        delete_broker_history(conn, user["id"], "upstox")
        s.audit(conn, user["id"], "upstox_disconnect")
    return {"ok": True}


class KiteApp(BaseModel):
    key: str = Field(min_length=6, max_length=120, pattern=r"^[A-Za-z0-9_-]+$")
    secret: str = Field(min_length=8, max_length=256, pattern=r"^[A-Za-z0-9_-]+$")


@app.get("/api/kite/status")
def kite_status(user=Depends(optional_user)):
    with s.db() as conn:
        saved = kite.connection(conn, user["id"]) if user else None
    expires = saved["expires"] if saved and saved["encrypted_access"] else None
    return {
        "configured": bool(saved), "connected": bool(expires and expires > time.time()),
        "expires": expires, "vault": bool(p.vault()), "watchlist": kite.DEFAULT_WATCHLIST,
        "redirect_path": "/api/kite/callback",
    }


@app.post("/api/kite/settings")
def kite_configure(body: KiteApp, request: Request, user=Depends(require_user)):
    throttle(request, "kite-auth", 15, 60)
    cipher = kite.vault()
    encrypted = cipher.encrypt(body.model_dump_json().encode()).decode()
    with s.db(True) as conn:
        conn.execute(
            "INSERT INTO kite_credentials(user_id,encrypted_app) VALUES(?,?) "
            "ON CONFLICT(user_id) DO UPDATE SET encrypted_app=excluded.encrypted_app,"
            "encrypted_access=NULL,expires=NULL,state_hash=NULL,state_expires=NULL", (user["id"], encrypted),
        )
        conn.execute("UPDATE provider_series SET state='Configured · awaiting sync' "
                     "WHERE user_id=? AND source='kite'", (user["id"],))
        s.audit(conn, user["id"], "kite_credentials_saved")
    return {"ok": True}


@app.post("/api/kite/login")
def kite_login(request: Request, user=Depends(require_user)):
    throttle(request, "kite-auth", 15, 60)
    nonce = secrets.token_urlsafe(32)
    with s.db(True) as conn:
        saved = kite.connection(conn, user["id"])
        config = kite.app_config(saved)
        conn.execute("UPDATE kite_credentials SET state_hash=?,state_expires=? WHERE user_id=?",
                     (hashlib.sha256(nonce.encode()).hexdigest(), int(time.time()) + 600, user["id"]))
    return {"url": kite.login_url(config["key"], nonce)}


@app.get("/api/kite/callback")
def kite_callback(state: str = "", request_token: str = "", status: str = "", user=Depends(optional_user)):
    failure = RedirectResponse("/connections?kite=login-failed", status_code=303)
    if not user or not state or len(state) > 128:
        return failure
    user_id = user["id"]
    nonce = hashlib.sha256(state.encode()).hexdigest()
    with s.db(True) as conn:
        saved = kite.connection(conn, user_id)
        if not (saved and saved["state_hash"] and saved["state_expires"] and saved["state_expires"] > time.time()
                and hmac.compare_digest(saved["state_hash"], nonce)):
            return failure
        consumed = "used:" + nonce
        conn.execute("UPDATE kite_credentials SET state_hash=?,state_expires=NULL WHERE user_id=?", (consumed, user_id))
    if status != "success" or not request_token or len(request_token) > 250:
        return failure
    try:
        config = kite.app_config(saved)
        token = kite.exchange_token(config["key"], config["secret"], request_token)
        encrypted = kite.vault().encrypt(token.encode()).decode()
    except kite.KiteError:
        return failure
    with s.db(True) as conn:
        written = conn.execute(
            "UPDATE kite_credentials SET encrypted_access=?,expires=?,state_hash=NULL "
            "WHERE user_id=? AND encrypted_app=? AND state_hash=?",
            (encrypted, kite.expiry(), user_id, saved["encrypted_app"], consumed),
        )
        if not written.rowcount:
            return failure
        s.audit(conn, user_id, "kite_connected")
    return RedirectResponse("/connections?kite=connected", status_code=303)


@app.delete("/api/kite/settings")
def kite_disconnect(user=Depends(require_user)):
    with s.db(True) as conn:
        conn.execute("DELETE FROM kite_credentials WHERE user_id=?", (user["id"],))
        delete_broker_history(conn, user["id"], "kite")
        s.audit(conn, user["id"], "kite_disconnected")
    return {"ok": True}


def kite_history(user_id, symbol, interval):
    credentials = kite.connected(user_id)
    mapping = kite.mapped(credentials, [symbol])
    if not mapping:
        raise kite.KiteError("This archived symbol has no current NSE mapping at Zerodha.", 404)
    bars = kite.historical(credentials, next(iter(mapping)), interval)
    with s.db() as conn:
        current = kite.connection(conn, user_id)
    if not current or current["encrypted_access"] != credentials["fingerprint"]:
        raise kite.KiteError("Kite Connect credentials changed. Reconnect and retry.", 409)
    return bars, credentials


@app.get("/api/kite/intraday/{symbol}")
def kite_intraday(symbol: str, request: Request, user=Depends(require_user)):
    throttle(request, "kite-history", 25, 60)
    bars, _ = kite_history(user["id"], symbol.upper(), "minute")
    return {"symbol": symbol.upper(), "bars": bars[-1800:], "source": "Zerodha Kite Connect"}


@app.post("/api/kite/sync/{symbol}")
def kite_sync(symbol: str, request: Request, user=Depends(require_user)):
    throttle(request, "kite-history", 25, 60)
    symbol = symbol.upper()
    user_id = user["id"]
    try:
        candles, credentials = kite_history(user_id, symbol, "day")
    except kite.KiteError as exc:
        if exc.status in (401, 403, 502):
            with s.db(True) as conn:
                conn.execute("UPDATE provider_series SET state='Failed connection',checked=? "
                             "WHERE user_id=? AND symbol=? AND source='kite'", (s.now(), user_id, symbol))
        raise
    if not candles:
        raise kite.KiteError("Zerodha returned no completed sessions for this instrument.", 422)
    with s.db(True) as conn:
        current = kite.connection(conn, user_id)
        if not current or current["encrypted_access"] != credentials["fingerprint"]:
            raise kite.KiteError("Kite Connect credentials changed. Reconnect and retry.", 409)
        bars = [tuple(bar[field] for field in s.COLUMNS.split(",")) for bar in candles]
        save_broker_history(conn, user_id, symbol, "kite", bars, s.now())
        s.audit(conn, user_id, "kite_daily_sync")
    return {"ok": True, "bars": len(candles), "latest": candles[-1]["day"]}


def same_socket_origin(socket):
    origin = socket.headers.get("origin")
    parsed = urlparse(origin or "")
    return parsed.scheme in {"http", "https"} and (
        origin == os.getenv("ALPHA_PUBLIC_ORIGIN") or parsed.netloc == socket.headers.get("host")
    )


def still_linked(socket, user_id, fingerprint):
    if not optional_user(socket):
        return False
    with s.db() as conn:
        latest = kite.connection(conn, user_id)
    return bool(latest and latest["encrypted_access"] == fingerprint and latest["expires"] > time.time())


@app.websocket("/api/kite/stream")
async def kite_stream(socket: WebSocket):
    user = await asyncio.to_thread(optional_user, socket) if same_socket_origin(socket) else None
    if not user:
        await socket.close(code=1008)
        return
    await socket.accept()
    user_id = user["id"]
    if user_id in ACTIVE_KITE_STREAMS:
        await socket.send_json({"type": "error", "message": "Close the other Live market tab and retry."})
        await socket.close(code=1008)
        return
    ACTIVE_KITE_STREAMS.add(user_id)
    watch = socket.query_params.get("symbols", ",".join(kite.DEFAULT_WATCHLIST))
    try:
        symbols = tuple(dict.fromkeys(watch.upper().split(","))) if len(watch) <= 700 else ()
        if not 1 <= len(symbols) <= 20:
            raise kite.KiteError("Subscribe to 1–20 NSE instruments.", 422)
        credentials = await asyncio.to_thread(kite.connected, user_id)
        tokens = await asyncio.to_thread(kite.mapped, credentials, symbols)
        if not tokens:
            raise kite.KiteError("None of these instruments are currently mapped at Zerodha.", 422)
        async with connect_websocket(kite.stream_url(credentials), open_timeout=10, close_timeout=1,
                                     ping_interval=20, max_size=512 * 1024) as feed:
            await feed.send(json.dumps({"a": "subscribe", "v": list(tokens)}))
            await feed.send(json.dumps({"a": "mode", "v": ["full", list(tokens)]}))
            await socket.send_json({"type": "connected", "symbols": list(tokens.values())})

            async def end_when_closed():
                while (await socket.receive())["type"] != "websocket.disconnect":
                    pass

            async def relay_ticks():
                checked = 0
                while True:
                    if time.monotonic() - checked > 8:
                        active = await asyncio.to_thread(still_linked, socket, user_id, credentials["fingerprint"])
                        if not active:
                            raise kite.KiteError("Kite Connect session ended. Reconnect to continue.", 401)
                        checked = time.monotonic()
                    frame = await asyncio.wait_for(feed.recv(), timeout=25)
                    if isinstance(frame, bytes):
                        ticks = kite.decode_frame(frame, tokens)
                        if ticks:
                            await socket.send_json({"type": "ticks", "quotes": ticks})
                    else:
                        try:
                            message = json.loads(frame)
                        except ValueError:
                            continue
                        if isinstance(message, dict) and message.get("type") == "error":
                            raise kite.KiteError("Zerodha rejected the stream. Check the Kite Connect data plan.", 403)

            tasks = [asyncio.create_task(end_when_closed()), asyncio.create_task(relay_ticks())]
            try:
                done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
    except WebSocketDisconnect:
        pass
    except kite.KiteError as exc:
        try:
            await socket.send_json({"type": "error", "message": str(exc)})
            await socket.close(code=1008)
        except (RuntimeError, WebSocketDisconnect):
            pass
    except Exception:
        try:
            await socket.send_json({"type": "error", "message": "Kite Connect stream disconnected. Check the data plan and retry."})
            await socket.close(code=1011)
        except (RuntimeError, WebSocketDisconnect):
            pass
    finally:
        ACTIVE_KITE_STREAMS.discard(user_id)


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=1200)


@app.post("/api/assistant")
def assistant(body: Question, user=Depends(research_access)):
    report = market(user)
    text = body.question.lower()
    selected = [x for x in report["universe"]
                if re.search(r"(?<!\w)" + re.escape(x["symbol"].lower()) + r"(?!\w)", text)
                or x["name"].split(" Ltd.")[0].lower() in text]
    if selected:
        return {"message": "These are archived closing prices and computed technical readings. News attribution requires a contemporaneous verified source.",
                "rows": selected[:6], "day": report["day"],
                "source": "Historical NSE research archive", "url": ARCHIVE_LINKS[selected[0]["kind"]]}
    if any(x in text for x in ("sector", "rotation")):
        return {"message": "Sector indices ranked by percentage change from the previous archived close.",
                "rows": sorted(report["sectors"], key=lambda x: x["pct"], reverse=True), "day": report["day"],
                "source": "NSE index research archive", "url": ARCHIVE_LINKS["Index"]}
    if any(x in text for x in ("momentum", "signal", "opportunit", "market", "breadth")):
        return {"message": "The strongest archived technical readings by absolute consensus strength. These observations describe the selected historical session.",
                "rows": report["radar"], "day": report["day"], "source": "Historical NSE research archive",
                "url": ARCHIVE_LINKS["Equity"]}
    return {"message": "Ask for a listed symbol, a two-stock comparison, sector performance or momentum. Use the Backtesting lab for a strategy run and the Portfolio workspace for private holdings.",
            "rows": [], "day": report["day"], "source": "NSE research archive", "url": ARCHIVE_LINKS["Equity"]}

class Label(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class Transaction(BaseModel):
    symbol: str = Field(max_length=32)
    day: date
    side: str = Field(pattern="^(Buy|Sell)$")
    quantity: int = Field(gt=0, le=1000000)
    price: float = Field(gt=0, le=1e8)
    fee: float = Field(default=0, ge=0, le=1e8)


def owned_portfolio(conn, user, key):
    result = conn.execute("SELECT * FROM portfolios WHERE user_id=? AND id=?", (user, key)).fetchone()
    if not result:
        raise HTTPException(404, "Portfolio unavailable.")
    return result


@app.get("/api/portfolios")
def portfolios(user=Depends(require_user)):
    with s.db() as conn:
        return [dict(x) for x in conn.execute("SELECT id,name FROM portfolios WHERE user_id=? ORDER BY id", (user["id"],))]


@app.post("/api/portfolios")
def new_portfolio(body: Label, user=Depends(require_user)):
    with s.db(True) as conn:
        if conn.execute("SELECT 1 FROM portfolios WHERE user_id=? AND name=?", (user["id"], body.name)).fetchone():
            raise HTTPException(409, "Portfolio name already exists.")
        result = conn.execute("INSERT INTO portfolios(user_id,name) VALUES(?,?)", (user["id"], body.name))
        return {"id": result.lastrowid, "name": body.name}


def open_lots(trades):
    balances = defaultdict(lambda: {"quantity": 0, "cost": 0., "realised": 0.})
    for trade in trades:
        holding = balances[trade["symbol"]]
        quantity = trade["quantity"]
        unit_cost = holding["cost"] / holding["quantity"] if holding["quantity"] else 0
        if trade["side"] == "Buy":
            holding["quantity"] += quantity
            holding["cost"] += quantity * trade["price"] + trade["fee"]
        else:
            if holding["quantity"] < quantity:
                raise ValueError("Selling would create a negative holding.")
            holding["quantity"] -= quantity
            holding["cost"] -= unit_cost * quantity
            holding["realised"] += quantity * (trade["price"] - unit_cost) - trade["fee"]
            if not holding["quantity"]:
                holding["cost"] = 0.
    return balances


@app.get("/api/portfolios/{key}")
def portfolio(key: int, user=Depends(require_user)):
    with s.db() as conn:
        owned = owned_portfolio(conn, user["id"], key)
        trades = [dict(x) for x in conn.execute(
            "SELECT * FROM transactions WHERE portfolio_id=? ORDER BY day,id", (key,))]
        holdings = open_lots(trades)
        rows, price_history = [], {}
        for sym, item in holdings.items():
            if not item["quantity"]:
                continue
            archived = s.bars(conn, sym, user["id"])
            last_trade = max(row["day"] for row in trades if row["symbol"] == sym)
            mark = archived[-1] if archived and archived[-1]["day"] >= last_trade else None
            if mark:
                price_history[sym] = {bar["day"]: bar["close"] for bar in archived[-300:]}
            qty = item["quantity"]
            rows.append({"symbol": sym, **item, "mark": mark["close"] if mark else None,
                         "source": "Broker EOD or historical archive", "day": mark["day"] if mark else None,
                         "sector": instrument(conn, sym)["sector"], "value": mark["close"] * qty if mark else None})
        nse = {bar["day"]: bar["close"] for bar in s.bars(conn, "NIFTY50", user["id"])[-300:]}
    priced = [item for item in rows if item["value"] is not None]
    risk = a.holdings_risk(priced, price_history, nse)
    value = sum(x["value"] or 0 for x in rows)
    marked_cost = sum(x["cost"] for x in rows if x["value"] is not None)
    return {"id": key, "name": owned["name"], "trades": trades, "holdings": rows, "priced_value": round(value, 2),
            "invested": round(sum(x["cost"] for x in rows), 2), "unrealised": round(value - marked_cost, 2),
            "realised": round(sum(x["realised"] for x in holdings.values()), 2),
            "unpriced": sum(x["value"] is None for x in rows), "risk": risk}


@app.post("/api/portfolios/{key}/trades")
def add_transactions(key: int, body: list[Transaction], user=Depends(require_user)):
    if not 1 <= len(body) <= 300:
        raise HTTPException(422, "Submit 1–300 transactions.")
    with s.db(True) as conn:
        owned_portfolio(conn, user["id"], key)
        for trade in body:
            meta = instrument(conn, trade.symbol)
            if meta["kind"] != "Equity" or trade.day > datetime.now(p.IST).date():
                raise HTTPException(422, "Use an equity and a transaction date no later than today.")
            conn.execute("INSERT INTO transactions(portfolio_id,symbol,day,side,quantity,price,fee) VALUES(?,?,?,?,?,?,?)",
                         (key, meta["symbol"], str(trade.day), trade.side, trade.quantity, trade.price, trade.fee))
        try:
            open_lots(conn.execute("SELECT * FROM transactions WHERE portfolio_id=? ORDER BY day,id", (key,)))
        except ValueError as exc:
            raise HTTPException(422, str(exc))
        s.audit(conn, user["id"], "portfolio_transactions")
    return {"ok": True}


class Paper(BaseModel):
    symbol: str = Field(max_length=32)
    side: str = Field(pattern="^(Buy|Sell)$")
    quantity: int = Field(gt=0, le=1000000)
    order_type: str = Field(pattern="^(Market|Limit|Stop)$")
    trigger: float | None = Field(default=None, gt=0, le=1e8)
    after: date
    through: date


class PaperCapital(BaseModel):
    capital: float = Field(ge=1000, le=1e9)


def create_paper(conn, user):
    conn.execute("INSERT OR IGNORE INTO paper_accounts VALUES(?,1000000,1000000)", (user,))


@app.get("/api/paper")
def paper(user=Depends(require_user)):
    with s.db(True) as conn:
        create_paper(conn, user["id"])
        account = dict(conn.execute("SELECT cash,initial_cash FROM paper_accounts WHERE user_id=?", (user["id"],)).fetchone())
        orders = [dict(x) for x in conn.execute("SELECT * FROM paper_orders WHERE user_id=? ORDER BY id", (user["id"],))]
    balances = open_lots([{"symbol": x["symbol"], "side": x["side"], "quantity": x["quantity"],
                          "price": x["fill_price"], "fee": x["fee"]} for x in orders if x["status"] == "Filled"])
    return {**account, "orders": orders, "holdings": [{"symbol": k, **v} for k, v in balances.items() if v["quantity"]],
            "realised": round(sum(x["realised"] for x in balances.values()), 2)}


@app.post("/api/paper/capital")
def set_paper_capital(body: PaperCapital, user=Depends(require_user)):
    with s.db(True) as conn:
        create_paper(conn, user["id"])
        if conn.execute("SELECT 1 FROM paper_orders WHERE user_id=?", (user["id"],)).fetchone():
            raise HTTPException(409, "Portfolio capital is locked after the first paper order.")
        conn.execute("UPDATE paper_accounts SET cash=?,initial_cash=? WHERE user_id=?",
                     (body.capital, body.capital, user["id"]))
    return {"ok": True}


@app.post("/api/paper")
def place_order(body: Paper, user=Depends(require_user)):
    if body.through <= body.after or (body.order_type != "Market" and body.trigger is None):
        raise HTTPException(422, "Use an expiry after the decision date and set a trigger for limit or stop orders.")
    with s.db(True) as conn:
        meta = instrument(conn, body.symbol)
        if meta["kind"] != "Equity":
            raise HTTPException(422, "Paper orders require an equity.")
        create_paper(conn, user["id"])
        sid, buy = user["id"], body.side == "Buy"
        last = conn.execute("SELECT MAX(COALESCE(fill_day,placed)) FROM paper_orders WHERE user_id=?", (sid,)).fetchone()[0]
        if last and str(body.after) < last:
            raise HTTPException(422, f"Use a decision date at or after the prior paper event on {last}.")
        candles = [bar for bar in s.bars(conn, meta["symbol"], sid)
                   if str(body.after) < bar["day"] <= str(body.through)]
        if not candles:
            raise HTTPException(422, "No daily sessions in the replay window. Sync this instrument or choose dates with available data.")
        price = day = fee = None
        for bar in candles:
            trigger = body.trigger
            if body.order_type == "Market":
                price = bar["open"]
            elif body.order_type == "Limit" and (bar["low"] <= trigger if buy else bar["high"] >= trigger):
                price = min(trigger, bar["open"]) if buy else max(trigger, bar["open"])
            elif body.order_type == "Stop" and (bar["high"] >= trigger if buy else bar["low"] <= trigger):
                price = max(trigger, bar["open"]) if buy else min(trigger, bar["open"])
            if price is not None:
                if bar["volume"] is None or body.quantity > bar["volume"] * .01:
                    raise HTTPException(422, "Order exceeds 1% of recorded session volume.")
                day = bar["day"]
                break
        state, placed = ("Filled", str(body.after)) if price is not None else ("Expired", candles[-1]["day"])
        if price is not None:
            price = round(price * (1.0005 if buy else .9995), 2)
            if body.order_type == "Limit":
                price = min(price, body.trigger) if buy else max(price, body.trigger)
            amount = price * body.quantity
            fee = round(amount * (.0016 if buy else .00145), 2)
            current = conn.execute("SELECT cash FROM paper_accounts WHERE user_id=?", (sid,)).fetchone()[0]
            holding = conn.execute("SELECT COALESCE(SUM(CASE side WHEN 'Buy' THEN quantity ELSE -quantity END),0) "
                                   "FROM paper_orders WHERE user_id=? AND symbol=? AND status='Filled'",
                                   (sid, meta["symbol"])).fetchone()[0]
            if (buy and amount + fee > current) or (not buy and body.quantity > holding):
                raise HTTPException(422, "Insufficient virtual cash or holdings for this fill.")
            delta = -amount - fee if buy else amount - fee
            conn.execute("UPDATE paper_accounts SET cash=round(cash+?,2) WHERE user_id=?", (delta, sid))
        conn.execute("INSERT INTO paper_orders(user_id,symbol,side,quantity,order_type,trigger,placed,status,fill_day,fill_price,fee)"
                     " VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                     (sid, meta["symbol"], body.side, body.quantity, body.order_type, body.trigger, placed, state, day, price, fee))
        s.audit(conn, sid, "paper_order_" + state.lower())
    return {"status": state, "day": day, "price": price, "fee": fee}


class RuleInput(Label):
    kind: str = Field(pattern="^(scanner|strategy)$")
    configuration: dict


@app.get("/api/rules/{kind}")
def rules(kind: str, user=Depends(require_user)):
    with s.db() as conn:
        return [{"id": row["id"], "name": row["name"], "configuration": json.loads(row["configuration"])}
                for row in conn.execute("SELECT * FROM saved_rules WHERE user_id=? AND kind=? ORDER BY name", (user["id"], kind))]


@app.post("/api/rules")
def save_rule(body: RuleInput, user=Depends(require_user)):
    config = json.dumps(body.configuration)
    if len(config) > 12000:
        raise HTTPException(413, "The rule configuration is too large.")
    with s.db(True) as conn:
        conn.execute("INSERT INTO saved_rules(user_id,kind,name,configuration) VALUES(?,?,?,?) "
                     "ON CONFLICT(user_id,kind,name) DO UPDATE SET configuration=excluded.configuration",
                     (user["id"], body.kind, body.name, config))
    return {"ok": True}


@app.delete("/api/rules/{key}")
def remove_rule(key: int, user=Depends(require_user)):
    with s.db(True) as conn:
        conn.execute("DELETE FROM saved_rules WHERE id=? AND user_id=?", (key, user["id"]))
    return {"ok": True}


class PriceAlert(BaseModel):
    symbol: str = Field(max_length=32)
    relation: str = Field(pattern="^(above|below)$")
    level: float = Field(gt=0, le=1e8)


@app.get("/api/alerts")
def alerts(user=Depends(require_user)):
    with s.db() as conn:
        result = []
        for row in conn.execute("SELECT * FROM alerts WHERE user_id=? ORDER BY id DESC", (user["id"],)):
            history = s.bars(conn, row["symbol"], user["id"])
            mark = history[-1] if history else None
            reached = bool(mark and (mark["close"] >= row["level"] if row["relation"] == "above" else mark["close"] <= row["level"]))
            result.append({**dict(row), "day": mark["day"] if mark else None, "price": mark["close"] if mark else None,
                           "reached": reached})
    return result


@app.post("/api/alerts")
def new_alert(body: PriceAlert, user=Depends(require_user)):
    with s.db(True) as conn:
        meta = instrument(conn, body.symbol)
        conn.execute("INSERT INTO alerts(user_id,symbol,relation,level,created) VALUES(?,?,?,?,?)",
                     (user["id"], meta["symbol"], body.relation, body.level, s.now()))
    return {"ok": True}


@app.delete("/api/alerts/{key}")
def remove_alert(key: int, user=Depends(require_user)):
    with s.db(True) as conn:
        conn.execute("DELETE FROM alerts WHERE id=? AND user_id=?", (key, user["id"]))
    return {"ok": True}


@app.websocket("/api/events")
async def events(socket: WebSocket):
    if not same_socket_origin(socket) or (not PREVIEW and not optional_user(socket)):
        await socket.close(code=1008)
        return
    await socket.accept()
    try:
        latest = None
        while True:
            if latest != news["checked"]:
                latest = news["checked"]
                await socket.send_json({"type": "news", "checked": latest, "feedStatus": news["checks"]})
            try:
                await asyncio.wait_for(socket.receive_text(), timeout=15)
            except TimeoutError:
                pass
    except WebSocketDisconnect:
        pass


class Export(BaseModel):
    title: str = Field(max_length=100)
    format: str = Field(pattern="^(csv|xlsx|pdf)$")
    source: str = Field(max_length=240)
    method: str = Field(max_length=1200)
    headers: list[str] = Field(min_length=1, max_length=20)
    rows: list[list[str | float | int | None]] = Field(max_length=2000)


def safe_cell(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


@app.post("/api/export")
def export(body: Export, request: Request, user=Depends(research_access)):
    throttle(request, "export", 30, 60)
    stamp = s.now()
    rows = [[safe_cell(x) for x in row[:20]] for row in body.rows]
    top = [[body.title], ["Generated", stamp], ["Source", body.source], ["Method", body.method],
           ["Risk", "Research and educational use. Market data, costs and results can be incomplete."], [], body.headers]
    if body.format == "csv":
        result = io.StringIO()
        csv.writer(result).writerows([[safe_cell(x) for x in row] for row in top] + rows)
        content, mime = result.getvalue().encode("utf-8-sig"), "text/csv"
    elif body.format == "xlsx":
        from openpyxl import Workbook
        from openpyxl.styles import Font
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Alpha Nexus"
        for row in top + rows:
            sheet.append([safe_cell(x) for x in row])
        sheet.freeze_panes = "A8"
        for cell in sheet[7]:
            cell.font = Font(bold=True)
            sheet.column_dimensions[cell.column_letter].width = 25
        buffer = io.BytesIO()
        workbook.save(buffer)
        content, mime = buffer.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        from html import escape
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4, landscape
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle
        buffer = io.BytesIO()
        styles = getSampleStyleSheet()
        doc = SimpleDocTemplate(buffer, pagesize=landscape(A4), rightMargin=35, leftMargin=35)
        story = [Paragraph(escape(body.title), styles["Title"])]
        story += [Paragraph(escape(" · ".join(row)), styles["BodyText"]) for row in top[1:5]]
        story.append(Spacer(1, 14))
        table = LongTable([[Paragraph(escape(str(x if x is not None else "")), styles["BodyText"]) for x in row]
                           for row in [body.headers] + rows], repeatRows=1,
                          colWidths=[700 / max(len(body.headers), 1)] * len(body.headers))
        table.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#d3f3eb")),
                                   ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f2f5f8")])]))
        story.append(table)
        doc.build(story)
        content, mime = buffer.getvalue(), "application/pdf"
    return StreamingResponse(iter([content]), media_type=mime,
                             headers={"Content-Disposition": f'attachment; filename="alpha-nexus-report.{body.format}"'})


dist = s.ROOT / "frontend" / "dist"
if (dist / "assets").exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")


@app.get("/downloads/source")
def source_download(user=Depends(research_access)):
    if upstream := os.getenv("ALPHA_SOURCE_URL"):
        return RedirectResponse(upstream, status_code=307)
    archive = s.ROOT / "delivery" / "alpha-nexus-ai.zip"
    if not archive.is_file():
        raise HTTPException(404, "Source bundle is being prepared.")
    return FileResponse(archive, filename=archive.name, media_type="application/zip")


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    if path.startswith("api/"):
        raise HTTPException(404)
    requested = (dist / path).resolve()
    if requested.is_relative_to(dist) and requested.is_file():
        return FileResponse(requested)
    index = dist / "index.html"
    if index.is_file():
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return Response("Build the frontend with npm run build in frontend.", status_code=503)
