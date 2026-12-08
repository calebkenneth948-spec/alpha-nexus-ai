"""Read-only Zerodha Kite Connect market data."""
import csv
import hashlib
import io
import json
import math
import struct
import time
from datetime import datetime, time as day_time, timedelta
from threading import Lock
from urllib.parse import urlencode

import httpx
from cryptography.fernet import InvalidToken

from . import providers, store

BASE = "https://api.kite.trade"
LOGIN = "https://kite.zerodha.com/connect/login"
STREAM = "wss://ws.kite.trade"
DEFAULT_WATCHLIST = ("NIFTY50", "BANKNIFTY", "RELIANCE", "HDFCBANK", "INFY", "TCS", "ICICIBANK", "SBIN")
INDEX_NAMES = {"NIFTY50": "NIFTY 50", "BANKNIFTY": "NIFTY BANK", "NIFTYIT": "NIFTY IT",
               "NIFTYMIDCAP": "NIFTY MIDCAP 100", "INDIAVIX": "INDIA VIX", "NIFTYAUTO": "NIFTY AUTO",
               "NIFTYENERGY": "NIFTY ENERGY", "NIFTYPHARMA": "NIFTY PHARMA", "NIFTYFMCG": "NIFTY FMCG",
               "NIFTYMETAL": "NIFTY METAL"}
IST = providers.IST
market_file = {}
market_checked = 0.0
market_lock = Lock()


class KiteError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def error_for(status, error_type):
    if status in {401, 403} and error_type == "TokenException":
        return KiteError("Kite Connect session expired. Sign in to Zerodha again.", 401)
    if status in {401, 403}:
        return KiteError("Zerodha denied access. Check your Kite Connect app and market-data subscription.", 403)
    if status == 429:
        return KiteError("Zerodha rate limit reached. Retry shortly.", 429)
    return KiteError("Zerodha could not complete the market-data request.")


def request(method, path, credentials=None, **kwargs):
    headers = {"X-Kite-Version": "3"}
    if credentials:
        headers["Authorization"] = "token " + credentials["key"] + ":" + credentials["access"]
    try:
        response = httpx.request(method, BASE + path, headers=headers, timeout=10, **kwargs)
    except httpx.HTTPError as exc:
        raise KiteError("Could not reach Zerodha Kite Connect.") from exc
    if response.is_error:
        try:
            error_type = response.json().get("error_type")
        except (ValueError, AttributeError):
            error_type = None
        raise error_for(response.status_code, error_type)
    return response


def from_json(response):
    try:
        payload = response.json()
        if payload["status"] == "success":
            return payload["data"]
    except (TypeError, ValueError, KeyError):
        pass
    raise KiteError("Kite Connect returned an invalid response.")


def login_url(key, state):
    return LOGIN + "?" + urlencode({"v": "3", "api_key": key, "redirect_params": urlencode({"state": state})})


def exchange_token(key, secret, request_token):
    checksum = hashlib.sha256((key + request_token + secret).encode()).hexdigest()
    result = from_json(request("POST", "/session/token", data={
        "api_key": key, "request_token": request_token, "checksum": checksum,
    }))
    if not isinstance(result, dict) or not isinstance(result.get("access_token"), str) or not result["access_token"]:
        raise KiteError("Zerodha did not issue an access token.")
    return result["access_token"]


def expiry(when=None):
    now = when or datetime.now(IST)
    return int(datetime.combine(now.astimezone(IST).date() + timedelta(days=1), day_time(6), tzinfo=IST).timestamp())


def connection(conn, user_id):
    return conn.execute("SELECT * FROM kite_credentials WHERE user_id=?", (user_id,)).fetchone()


def vault():
    cipher = providers.vault()
    if not cipher:
        raise KiteError("Set ALPHA_FERNET_KEY to enable the secure Kite Connect credential store.", 503)
    return cipher


def app_config(row):
    if not row:
        raise KiteError("Save a Kite Connect API key and secret first.", 409)
    try:
        return json.loads(vault().decrypt(row["encrypted_app"].encode()))
    except (InvalidToken, ValueError) as exc:
        raise KiteError("Credentials could not be read. Save your Kite Connect settings again.", 409) from exc


def connected(user_id):
    with store.db() as conn:
        row = connection(conn, user_id)
    if not row or not row["encrypted_access"] or (row["expires"] or 0) <= time.time():
        raise KiteError("Sign in to Zerodha from Data connections.", 401)
    try:
        return {
            "key": app_config(row)["key"],
            "access": vault().decrypt(row["encrypted_access"].encode()).decode(),
            "fingerprint": row["encrypted_access"],
            "expires": row["expires"],
        }
    except InvalidToken as exc:
        raise KiteError("Kite Connect credentials changed. Reconnect to Zerodha.", 401) from exc


def instruments(credentials):
    global market_file, market_checked
    with market_lock:
        if market_file and time.monotonic() - market_checked < 1800:
            return market_file
    result = request("GET", "/instruments/NSE", credentials)
    try:
        indexed = {}
        content = result.content
        if len(content) > 12_000_000:
            raise ValueError
        for row in csv.DictReader(io.StringIO(content.decode("utf-8-sig"))):
            if row.get("exchange") != "NSE" or not row.get("instrument_token", "").isdigit():
                continue
            if row.get("segment") not in {"INDICES", "NSE"}:
                continue
            indexed[row["tradingsymbol"].upper()] = int(row["instrument_token"])
    except (KeyError, ValueError) as exc:
        raise KiteError("Kite Connect returned an invalid instrument list.") from exc
    if not indexed:
        raise KiteError("Kite Connect returned no NSE instrument mappings.")
    with market_lock:
        market_file = indexed
        market_checked = time.monotonic()
    return indexed


def mapped(credentials, symbols):
    with store.db() as conn:
        choices = {row["symbol"]: row for row in conn.execute("SELECT symbol,name,kind FROM instruments")}
    allowed = [symbol for symbol in symbols if symbol in choices]
    if not allowed:
        raise KiteError("Choose an NSE instrument from the research universe.", 422)
    by_name = instruments(credentials)
    return {
        by_name[name]: symbol for symbol in allowed
        if (name := INDEX_NAMES.get(symbol, symbol)) in by_name
    }


def historical(credentials, token, interval):
    if interval not in {"minute", "day"}:
        raise ValueError("Unsupported interval")
    now = datetime.now(IST)
    since = now - timedelta(days=6 if interval == "minute" else 600)
    payload = from_json(request("GET", f"/instruments/historical/{token}/{interval}", credentials, params={
        "from": since.strftime("%Y-%m-%d 09:15:00"),
        "to": now.strftime("%Y-%m-%d %H:%M:%S"),
    }))
    result = {}
    try:
        for stamp, raw_open, raw_high, raw_low, raw_close, volume, *_ in payload["candles"]:
            candle_at = datetime.fromisoformat(stamp).astimezone(IST)
            dt = candle_at.date()
            if candle_at > now or interval == "day" and (dt == now.date() and now.time() < day_time(15, 35)):
                continue
            if interval == "minute" and candle_at + timedelta(minutes=1) > now:
                continue
            values = [float(x) for x in (raw_open, raw_high, raw_low, raw_close)]
            if not all(math.isfinite(x) and x > 0 for x in values) or values[1] != max(values) or values[2] != min(values):
                continue
            key = int(candle_at.timestamp()) if interval == "minute" else dt.isoformat()
            result[key] = dict(zip(("open", "high", "low", "close"), values)) | {
                "time" if interval == "minute" else "day": key, "volume": int(volume),
            }
    except (KeyError, TypeError, ValueError) as exc:
        raise KiteError("Kite Connect returned an invalid candle response.") from exc
    return [result[key] for key in sorted(result)]


def decode_frame(frame, tokens):
    if len(frame) < 2:
        return []
    read_u16 = lambda offset: struct.unpack_from(">H", frame, offset)[0]
    count, offset = read_u16(0), 2
    result = []
    for _ in range(count):
        if offset + 2 > len(frame):
            return []
        size = read_u16(offset)
        start = offset + 2
        offset = start + size
        if offset > len(frame):
            return []
        if size not in (32, 184):
            continue
        value = lambda field: struct.unpack_from(">I", frame, start + field)[0]
        token = value(0)
        symbol = tokens.get(token)
        if not symbol:
            continue
        last = value(4) / 100
        close = value(20 if size == 32 else 40) / 100
        exchange, trade = value(28 if size == 32 else 60), value(44) if size == 184 else 0
        if last <= 0 or not 946684800 <= exchange <= time.time() + 120:
            continue
        result.append({
            "symbol": symbol, "price": last, "pct": round((last / close - 1) * 100, 2) if close else None,
            "exchange_time": exchange, "trade_time": trade or None,
            "volume": value(16) if size == 184 else None,
            "bid": value(68) / 100 if size == 184 and value(68) else None,
            "ask": value(128) / 100 if size == 184 and value(128) else None,
        })
    return result


def stream_url(credentials):
    return STREAM + "?" + urlencode({"api_key": credentials["key"], "access_token": credentials["access"]})
