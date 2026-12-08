"""Smoke-test the authenticated release with or without an archive."""
import os
import time

from playwright.sync_api import expect, sync_playwright

ORIGIN = os.getenv("ALPHA_TEST_ORIGIN", "http://127.0.0.1:3001")
ARCHIVE_DAY = os.getenv("ALPHA_TEST_ARCHIVE_DAY")


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("ALPHA_CHROMIUM", "/usr/bin/chromium"),
                                             args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1340, "height": 900})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(ORIGIN + "/", wait_until="domcontentloaded")
        expect(page.get_by_role("heading", name="Sign in", exact=True)).to_be_visible()
        expect(page.get_by_role("navigation", name="Main navigation")).to_have_count(0)
        expect(page.get_by_text("Stock prices", exact=True)).to_have_count(0)
        expect(page.get_by_text("Historical EOD", exact=True)).to_have_count(0)
        if output := os.getenv("ALPHA_TEST_SCREENSHOT"):
            page.screenshot(path=output)
        for path in ("/api/market?mode=archive", "/api/instruments/NIFTY50", "/api/status", "/api/portfolios"):
            assert page.request.get(ORIGIN + path).status == 401, path
        page.get_by_role("button", name="Create an account").click()
        expect(page.get_by_role("heading", name="Create your account")).to_be_visible()
        page.get_by_label("Email address").fill(f"railway-smoke-{time.time_ns()}@example.test")
        page.get_by_label("Password").fill("Test-only-passphrase-2026")
        page.get_by_role("button", name="Create account", exact=True).click()
        expect(page.get_by_role("heading", name="Market overview")).to_be_visible()
        response = page.request.get(ORIGIN + "/api/market?mode=auto")
        assert response.ok, response.text()
        market = response.json()
        if ARCHIVE_DAY:
            assert market["data_mode"] == "archive" and market["day"] == ARCHIVE_DAY and market["universe"]
            expect(page.get_by_text("Historical EOD", exact=True)).to_be_visible()
            expect(page.locator(".chart-host canvas").first).to_be_visible()
            page.get_by_role("button", name="Live market", exact=True).click()
            page.get_by_role("link", name="Historical overview").click()
            expect(page.get_by_role("heading", name="Market overview")).to_be_visible()
        else:
            assert market["data_mode"] == "broker" and not market["universe"] and len(market["catalog"]) == 60
        page.get_by_role("button", name="Search stocks or indices").click()
        page.get_by_label("Search by company, symbol or index").fill("Reliance")
        expect(page.get_by_role("button", name="RELIANCE", exact=False).last).to_be_visible()
        page.keyboard.press("Escape")
        page.get_by_role("button", name="Data connections", exact=True).first.click()
        expect(page.get_by_role("heading", name="Zerodha Kite Connect")).to_be_visible()
        expect(page.locator('select[aria-label="Instrument"]')).to_have_count(0)
        page.get_by_role("button", name="Account and display settings").click()
        page.get_by_role("button", name="Sign out", exact=True).click()
        expect(page.get_by_role("heading", name="Sign in", exact=True)).to_be_visible()
        assert page.request.get(ORIGIN + "/api/market?mode=auto").status == 401
        assert not errors, errors
        print("PASS minimal sign-in, account creation, protected workspace, catalogue and sign-out")

        mobile = browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        mobile.goto(ORIGIN + "/")
        expect(mobile.get_by_role("heading",name="Sign in",exact=True)).to_be_visible()
        assert mobile.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        print("PASS mobile sign-in layout")
        browser.close()


if __name__ == "__main__":
    main()
