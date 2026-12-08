"""Service integration tests. Synthetic bars below are isolated in the test database."""
import asyncio
import gzip
import json
import math
import os
import struct
import tempfile
import time
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from backend import analytics as qa
from backend import main as service
from backend import store

HEAD = {"x-alpha-request": "1"}


def test_history():
    values = []
    for i in range(460):
        close = round(110 + .15 * i + 15 * math.sin(i / 13), 2)
        day = date(2019, 1, 1) + timedelta(days=i)
        values.append([day.isoformat(), close - .4, close + 1.6, close - 1.6, close, 240000])
    return values


class TerminalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        root = Path(cls.temp.name)
        archive = root / "archive.json.gz"
        history = test_history()
        instruments = [
            {"symbol": "RELIANCE", "name": "Reliance Industries Ltd.", "sector": "Energy", "type": "Equity",
             "key": "NSE_EQ|INE002A01018", "source": "Test fixture", "bars": history},
            {"symbol": "NIFTY50", "name": "Nifty 50", "sector": "Benchmark", "type": "Index",
             "key": "NSE_INDEX|Nifty 50", "source": "Test fixture",
             "bars": [row[:-1] + [None] for row in history]},
        ]
        with gzip.open(archive, "wt") as output:
            json.dump(instruments, output)
        cls.settings = [
            patch.object(store, "DATA", root), patch.object(store, "DB", root / "test.sqlite"),
            patch.object(store, "ARCHIVE", archive), patch.object(service, "PREVIEW", True),
            patch.object(service, "OPEN_REGISTRATION", True), patch.object(service, "COOKIE_SECURE", True),
            patch.object(service, "refresh_news", lambda: None), patch.object(service, "REFRESH_MINUTES", 0),
            patch.dict(os.environ, {"ALPHA_FERNET_KEY": Fernet.generate_key().decode()}),
        ]
        for item in cls.settings:
            item.start()
        service.market_snapshot.cache_clear()
        store.init()

    @classmethod
    def tearDownClass(cls):
        service.market_snapshot.cache_clear()
        for item in reversed(cls.settings):
            item.stop()
        cls.temp.cleanup()

    def setUp(self):
        self.client = TestClient(service.app, base_url="https://testserver")
        self.addCleanup(self.client.close)

    def account(self, email):
        response = self.client.post("/api/register", headers=HEAD, json={"email": email, "password": "correct-horse-battery"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("HttpOnly", response.headers["set-cookie"])
        self.assertIn("Secure", response.headers["set-cookie"])
        return response

    def post(self, path, data, expected=200):
        result = self.client.post(path, json=data, headers=HEAD)
        self.assertEqual(result.status_code, expected, result.text)
        return result

    def test_archive_data_and_logs(self):
        market = self.client.get("/api/market").json()
        self.assertEqual(market["session"], "Historical EOD")
        self.assertEqual(market["featured"][0]["symbol"], "NIFTY50")
        self.assertFalse(market["live"])
        self.assertEqual(self.client.get("/api/instruments/RELIANCE").json()["bars"][-1]["close"], test_history()[-1][-2])
        logs = self.client.get("/api/signals").json()
        self.assertEqual(logs[0]["mode"], "archive")
        with self.assertRaises(KeyError):
            _ = logs[0]["signal"]["probability"]

    def test_guardrails_and_session_scope(self):
        self.assertEqual(self.client.get("/api/paper").status_code, 401)
        self.assertEqual(self.client.post("/api/portfolio", json={}).status_code, 403)
        denied = self.client.post("/api/register", headers={**HEAD, "sec-fetch-site": "cross-site"}, json={})
        self.assertEqual(denied.status_code, 403)
        self.account("guard@example.test")
        self.assertEqual(self.client.get("/api/admin/audit").status_code, 403)
        self.post("/api/logout", {})
        session = self.client.get("/api/session").json()
        self.assertIsNone(session["user"])
        self.post("/api/login", {"email": "guard@example.test", "password": "correct-horse-battery"})

    def test_strategy_next_bar_and_model(self):
        config = {"symbol": "RELIANCE", "start": "2019-04-01", "end": "2020-03-27", "strategy": "EMA crossover"}
        out = self.post("/api/backtest", config).json()
        self.assertGreater(len(out["trades"]), 0)
        self.assertEqual(out["metrics"]["Trades"], len(out["trades"]))
        self.assertTrue(all(t["exit_day"] >= t["entry_day"] for t in out["trades"]))
        self.assertEqual(out["source"], "Test fixture")
        self.assertIn("trailing", out["assumptions"][2])
        self.post("/api/backtest", {**config, "strategy": "Custom", "conditions": []}, 422)
        model = self.client.get("/api/model/RELIANCE").json()
        self.assertGreater(model["testing"], 50)
        self.assertTrue(0 <= model["brier"] <= 1)

    def test_no_lookahead_on_entry(self):
        raw = test_history()
        bars = [dict(zip(("day","open","high","low","close","volume"), row)) for row in raw]
        config = qa.Backtest(symbol="RELIANCE", start="2019-03-01", end="2020-03-23", strategy="Custom",
                             conditions=[qa.Condition(metric="close", value=0, operator=">")])
        result = qa.backtest(bars, config, bars)
        first = result["trades"][0]
        self.assertGreater(first["entry_day"], "2019-03-01")
        entry_bar = next(b for b in bars if b["day"] == first["entry_day"])
        self.assertAlmostEqual(first["entry"], entry_bar["open"] * 1.0005, places=2)
        changed = [dict(row) for row in bars]
        next(row for row in changed if row["day"] == first["entry_day"])["volume"] = 1
        self.assertEqual(qa.backtest(changed, config, changed)["trades"][0]["quantity"], first["quantity"])

    def test_exports(self):
        payload = {"title": "Risk", "source": "Test fixture", "method": "Integration test", "headers": ["Symbol", "Value"],
                   "rows": [["=SUM(A1)", 0]]}
        for kind, signature in (("csv", b"\xef\xbb\xbf"), ("xlsx", b"PK"), ("pdf", b"%PDF")):
            result = self.post("/api/export", {**payload, "format": kind})
            self.assertTrue(result.content.startswith(signature))
            self.assertIn("." + kind, result.headers["content-disposition"])
            if kind == "csv":
                self.assertIn(b"'=SUM", result.content)

    def test_private_paper_and_portfolio(self):
        self.account("portfolio@example.test")
        book = self.post("/api/portfolios", {"name": "Integration book"}).json()["id"]
        trade = {"symbol": "RELIANCE", "side": "Buy", "day": "2019-03-01", "quantity": 4, "price": 115, "fee": 2}
        self.post(f"/api/portfolios/{book}/trades", [trade])
        self.post(f"/api/portfolios/{book}/trades", [{**trade, "side": "Sell", "quantity": 5}], 422)
        holding = self.client.get(f"/api/portfolios/{book}").json()["holdings"][0]
        self.assertEqual(holding["quantity"], 4)
        self.assertEqual(holding["cost"], 462)
        risk = self.client.get(f"/api/portfolios/{book}").json()["risk"]
        self.assertGreaterEqual(risk["observations"], 60)
        self.assertEqual(risk["largest_weight"], 100)
        order = {"symbol": "RELIANCE", "side": "Buy", "quantity": 10, "order_type": "Market",
                 "after": "2019-02-01", "through": "2019-02-04"}
        result = self.post("/api/paper", order).json()
        self.assertEqual(result["day"], "2019-02-02")
        self.assertEqual(result["status"], "Filled")
        self.assertEqual(self.client.get("/api/paper").json()["holdings"][0]["quantity"], 10)
        self.post("/api/logout", {})
        self.account("other@example.test")
        self.assertEqual(self.client.get(f"/api/portfolios/{book}").status_code, 404)
        self.assertEqual(self.client.get("/api/paper").json()["orders"], [])

    def test_provider_storage_and_stale_signal_interlock(self):
        self.account("broker@example.test")
        token = "fixture-token-server-only"
        self.post("/api/provider", {"token": token})
        with store.db() as conn:
            encrypted = conn.execute("SELECT encrypted_token FROM provider_settings ORDER BY user_id DESC").fetchone()[0]
            self.assertNotEqual(encrypted, token)
        history = test_history()
        with patch.object(service.p, "fetch_daily", return_value=history):
            self.post("/api/provider/sync/RELIANCE", {})
        quote = self.client.get("/api/instruments/RELIANCE").json()
        self.assertEqual(quote["mode"], "Stale broker EOD")
        self.assertIsNone(quote["signal"])
        with patch.object(service, "expected_session", return_value=history[-1][0]):
            with patch.object(service.p, "fetch_daily", return_value=history):
                self.post("/api/provider/sync/RELIANCE", {})
            self.assertEqual(self.client.get("/api/signals/forward").json()[0]["day"], history[-1][0])
            current = self.client.get("/api/instruments/RELIANCE").json()
            self.assertTrue(current["fresh"])
            self.assertIsNotNone(current["signal"])
            self.assertTrue(self.client.get("/api/market?mode=broker").json()["featured"][0]["fresh"])
            with patch.object(service.p, "fetch_daily", side_effect=ValueError("Expired token")):
                self.post("/api/provider/sync/RELIANCE", {}, 502)
            self.assertIsNone(self.client.get("/api/instruments/RELIANCE").json()["signal"])
        self.assertEqual(self.client.delete("/api/provider", headers=HEAD).status_code, 200)
        self.assertEqual(self.client.get("/api/instruments/RELIANCE").json()["mode"], "Historical archive")

    def test_directional_tracking_uses_future_eligible_bars_and_stop_first(self):
        starting = {"direction": 1, "entry": [98, 102], "stop": 95, "targets": [105, 110, 115]}
        bars = [{"day": "2020-01-02", "open": 110, "high": 111, "low": 96, "close": 110},
                {"day": "2020-01-03", "open": 100, "high": 112, "low": 94, "close": 105}]
        result = qa.track_signal(starting, bars)
        self.assertEqual(result["entry"], "2020-01-03")
        self.assertEqual(result["outcome"], "Stop triggered")
        self.assertEqual(result["net"], -5.4)

    def test_zerodha_authorisation_and_signed_in_data_paths(self):
        self.assertEqual(self.client.get("/api/kite/intraday/RELIANCE").status_code, 401)
        self.account("kite@example.test")
        key, secret = "kite-test-api", "kite-test-secret"
        self.post("/api/kite/settings", {"key": key, "secret": secret})
        status = self.client.get("/api/kite/status").json()
        self.assertTrue(status["configured"])
        self.assertFalse(status["connected"])
        with store.db() as conn:
            encrypted = conn.execute("SELECT encrypted_app FROM kite_credentials").fetchone()[0]
            self.assertNotIn(secret, encrypted)
        auth = self.post("/api/kite/login", {}).json()["url"]
        self.assertEqual(urlsplit(auth).hostname, "kite.zerodha.com")
        nonce = parse_qs(parse_qs(urlsplit(auth).query)["redirect_params"][0])["state"][0]
        pending = "/api/kite/callback"
        with patch.object(service.kite, "exchange_token", return_value="valid-test-token") as exchange:
            bad = self.client.get(pending, params={"state": "wrong", "request_token": "stub", "status": "success"},
                                  follow_redirects=False)
            self.assertEqual(bad.headers["location"], "/connections?kite=login-failed")
            exchange.assert_not_called()
            payload = {"state": nonce, "request_token": "stub", "status": "success"}
            result = self.client.get(pending, params=payload, follow_redirects=False)
            self.assertEqual(result.headers["location"], "/connections?kite=connected")
            self.assertTrue(self.client.get("/api/kite/status").json()["connected"])
            self.client.get(pending, params=payload, follow_redirects=False)
            exchange.assert_called_once_with(key, secret, "stub")

        candle_day = test_history()[-1][0]
        candles = [dict(zip(("day","open","high","low","close","volume"), row)) for row in test_history()]
        with patch.object(service.kite, "mapped", return_value={738561: "RELIANCE"}), \
             patch.object(service.kite, "historical", return_value=candles), \
             patch.object(service, "expected_session", return_value=candle_day):
            result = self.post("/api/kite/sync/RELIANCE", {}).json()
            self.assertEqual(result["latest"], candle_day)
            stock = self.client.get("/api/instruments/RELIANCE").json()
            self.assertEqual(stock["mode"], "Broker EOD")
            self.assertEqual(stock["source"], "Zerodha Kite Connect · Daily historical API")
            self.assertIsNotNone(stock["signal"])
            self.assertEqual(self.client.get("/api/market?mode=broker").json()["featured"][0]["symbol"], "RELIANCE")
        with patch.object(service.kite, "historical", side_effect=service.kite.KiteError("Denied", 403)), \
             patch.object(service.kite, "mapped", return_value={738561: "RELIANCE"}):
            self.post("/api/kite/sync/RELIANCE", {}, 403)
        self.assertIsNone(self.client.get("/api/instruments/RELIANCE").json()["signal"])

        class TestFeed:
            sent = []
            first = True

            async def __aenter__(self):
                return self

            async def __aexit__(self, *params):
                pass

            async def send(self, frame):
                self.sent.append(json.loads(frame))

            async def recv(self):
                if self.first:
                    self.first = False
                    packet = bytearray(184)
                    for slot, value in ((0, 738561), (4, 203125), (16, 22000), (40, 200000),
                                        (44, int(time.time())), (60, int(time.time())), (68, 203000), (128, 203200)):
                        struct.pack_into(">I", packet, slot, value)
                    return struct.pack(">HH", 1, len(packet)) + packet
                await asyncio.sleep(30)

        feed = TestFeed()
        with patch.object(service, "connect_websocket", return_value=feed), \
             patch.object(service.kite, "mapped", return_value={738561: "RELIANCE"}):
            with self.client.websocket_connect("wss://testserver/api/kite/stream?symbols=RELIANCE",
                                               headers={"origin": "https://testserver"}) as stream:
                self.assertEqual(stream.receive_json()["type"], "connected")
                received = stream.receive_json()["quotes"][0]
                self.assertEqual(received["price"], 2031.25)
                self.assertEqual(received["bid"], 2030)
                self.assertEqual(received["ask"], 2032)
                self.assertEqual(feed.sent[1]["v"], ["full", [738561]])
        self.assertEqual(self.client.delete("/api/kite/settings", headers=HEAD).status_code, 200)
        self.assertEqual(self.client.get("/api/instruments/RELIANCE").json()["mode"], "Historical archive")

    def test_zerodha_index_packets_ignore_heartbeats_and_truncation(self):
        packet = struct.pack(">8I", 256265, 2460050, 2480000, 2450000, 2470000, 2450000, 0, int(time.time()))
        frame = struct.pack(">HH", 1, len(packet)) + packet
        self.assertEqual(service.kite.decode_frame(frame, {256265: "NIFTY50"})[0]["price"], 24600.5)
        self.assertEqual(service.kite.decode_frame(frame[:-2], {256265: "NIFTY50"}), [])
        self.assertEqual(service.kite.decode_frame(b"\x00", {256265: "NIFTY50"}), [])

    def test_saved_scanner_and_alerts(self):
        self.account("rules@example.test")
        self.post("/api/rules", {"kind": "scanner", "name": "Flow", "configuration": {"sector": "Energy"}})
        saved = self.client.get("/api/rules/scanner").json()[0]
        self.assertEqual(saved["configuration"]["sector"], "Energy")
        self.post("/api/alerts", {"symbol": "RELIANCE", "relation": "above", "level": 1})
        alerts = self.client.get("/api/alerts").json()
        self.assertTrue(alerts[0]["reached"])
        self.assertEqual(self.client.delete(f"/api/alerts/{alerts[0]['id']}", headers=HEAD).status_code, 200)
        self.assertEqual(self.client.get("/api/alerts").json(), [])

    def test_assistant_and_same_origin_events(self):
        answer = self.post("/api/assistant", {"question": "Analyse RELIANCE"}).json()
        self.assertEqual(answer["rows"][0]["symbol"], "RELIANCE")
        self.assertIsNotNone(answer["day"])
        with patch.dict(service.news, {"checked": "2026-12-05T00:00:00+00:00", "checks": {"SEBI": "Operational"}}):
            with self.client.websocket_connect("/api/events", headers={"origin": "https://testserver"}) as socket:
                self.assertEqual(socket.receive_json()["type"], "news")
