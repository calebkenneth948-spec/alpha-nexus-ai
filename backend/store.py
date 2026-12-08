import gzip
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.getenv("ALPHA_DATA_DIR", ROOT / "data"))
DB = DATA / "terminal.sqlite3"
ARCHIVE = Path(os.getenv("ALPHA_ARCHIVE", ROOT / "data" / "archive.json.gz"))
BUNDLED_EQUITIES = ROOT / "data" / "equities.json.gz"
COLUMNS = "day,open,high,low,close,volume"


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def db(write=False):
    connection = sqlite3.connect(DB, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    try:
        if write:
            connection.execute("BEGIN IMMEDIATE")
        yield connection
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()


def init():
    DATA.mkdir(parents=True, exist_ok=True)
    with db() as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.executescript((ROOT / "backend" / "schema.sql").read_text())
    with db(True) as conn:
        columns = {col["name"] for col in conn.execute("PRAGMA table_info(provider_series)")}
        if "source" not in columns:
            conn.execute("ALTER TABLE provider_series ADD COLUMN source TEXT NOT NULL DEFAULT 'upstox'")
    with db(True) as conn:
        if not conn.execute("SELECT 1 FROM instruments LIMIT 1").fetchone():
            catalog = json.loads((ROOT / "backend" / "instrument_catalog.json").read_text())
            conn.executemany("INSERT INTO instruments VALUES (?,?,?,?,?,?)",
                             [(item["symbol"], item["name"], item["sector"], item["type"], item["key"],
                               "NSE instrument catalogue") for item in catalog])
        archive_path = ARCHIVE if ARCHIVE.is_file() else BUNDLED_EQUITIES
        if archive_path.is_file() and not conn.execute("SELECT 1 FROM candles LIMIT 1").fetchone():
            with gzip.open(archive_path, "rt", encoding="utf-8") as archive:
                for item in json.load(archive):
                    conn.execute("INSERT INTO instruments VALUES (?,?,?,?,?,?) "
                                 "ON CONFLICT(symbol) DO UPDATE SET name=excluded.name,sector=excluded.sector,"
                                 "kind=excluded.kind,provider_key=excluded.provider_key,source=excluded.source",
                                 (item["symbol"], item["name"], item["sector"], item["type"], item["key"], item["source"]))
                    conn.executemany("INSERT INTO candles VALUES (?,?,?,?,?,?,?)",
                                     [(item["symbol"], *bar) for bar in item["bars"]])


def bars(conn, symbol, user=None):
    if user is not None:
        rows = conn.execute(f"SELECT {COLUMNS} FROM provider_candles WHERE user_id=? AND symbol=? ORDER BY day",
                            (user, symbol)).fetchall()
        if rows:
            return rows
    return conn.execute(f"SELECT {COLUMNS} FROM candles WHERE symbol=? ORDER BY day", (symbol,)).fetchall()


def audit(conn, user, action):
    conn.execute("INSERT INTO audit(user_id,action,created) VALUES (?,?,?)", (user, action, now()))


def digest(password):
    salt = secrets.token_bytes(16)
    return salt.hex() + ":" + hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1,
                                              maxmem=64 * 1024**2).hex()


def verify(password, encoded):
    salt, key = encoded.split(":")
    actual = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**15, r=8, p=1,
                            maxmem=64 * 1024**2).hex()
    return hmac.compare_digest(key, actual)
