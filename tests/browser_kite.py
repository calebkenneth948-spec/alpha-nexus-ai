"""Exercise the live preview UI with browser-local fixtures and no broker credentials."""
import json
import os
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from playwright.sync_api import expect, sync_playwright

ORIGIN = os.getenv("ALPHA_TEST_ORIGIN", "http://127.0.0.1:3000")


def main():
    day = datetime.now(ZoneInfo("Asia/Kolkata"))
    latest = int(day.replace(hour=11, minute=0, second=4, microsecond=0).timestamp())
    status = {
        "configured": True, "connected": True, "expires": latest + 86400, "vault": True,
        "watchlist": ["NIFTY50", "RELIANCE"], "redirect_path": "/api/kite/callback",
    }
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("ALPHA_CHROMIUM", "/usr/bin/chromium"),
                                             args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1380, "height": 980})
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.route("**/api/session", lambda route: route.fulfill(json={
            "user": {"id": 1, "email": "test-preview@example.test", "role": "researcher"},
            "registration": True, "preview": True,
        }))
        fixture = {"symbol": "NIFTY50", "price": 24992.75, "pct": .36, "exchange_time": latest,
                   "trade_time": None, "bid": None, "ask": None, "volume": None}

        sockets = []
        page.route_web_socket(re.compile(r"/api/kite/stream\?"), lambda socket: sockets.append(socket))
        page.route("**/api/kite/status**", lambda route: route.fulfill(json=status))
        page.route("**/api/kite/intraday/*", lambda route: route.fulfill(json={
            "symbol": "NIFTY50", "source": "Zerodha test fixture",
            "bars": [{"time": latest - latest % 60 - 60, "open": 24971.2, "high": 25000,
                      "low": 24950, "close": 24975, "volume": 0}],
        }))
        page.goto(ORIGIN + "/connections")
        expect(page.get_by_role("heading", name="Zerodha Kite Connect")).to_be_visible()
        expect(page.get_by_role("button", name="Reconnect Zerodha")).to_be_visible()
        expect(page.get_by_label("Kite Connect redirect URL")).to_have_value(ORIGIN + "/api/kite/callback")
        page.get_by_role("link", name="Open Live market").click()
        expect(page.get_by_role("heading", name="Live market", exact=True)).to_be_visible()
        expect(page.locator(".kite-chart canvas").first).to_be_visible()
        assert sockets, "Preview did not open the Zerodha socket."
        sockets[-1].send(json.dumps({"type": "connected", "symbols": ["NIFTY50", "RELIANCE"]}))
        sockets[-1].send(json.dumps({"type": "ticks", "quotes": [fixture]}))
        expect(page.locator(".kite-quote strong")).to_have_text("24,992.75")
        assert not errors, errors
        print("PASS connected Zerodha settings, redirect URL, minute chart and streamed price")
        browser.close()


if __name__ == "__main__":
    main()
