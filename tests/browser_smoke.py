"""Headless Chromium system test. Use an isolated database and research archive."""
import os
import time

from playwright.sync_api import expect, sync_playwright

ORIGIN = os.getenv("ALPHA_TEST_ORIGIN", "http://127.0.0.1:3001")


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("ALPHA_CHROMIUM", "/usr/bin/chromium"),
                                             args=["--no-sandbox"])
        page = browser.new_page(viewport={"width":1440,"height":1060}, accept_downloads=True)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))

        def visit(path, heading):
            page.goto(ORIGIN + path, wait_until="domcontentloaded")
            expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()

        visit("/", "Market overview")
        expect(page.locator(".market-card")).to_have_count(4)
        expect(page.locator(".chart-host canvas").first).to_be_visible()
        page.get_by_role("button", name="NIFTY BANK Banking index", exact=False).click()
        expect(page.get_by_role("combobox", name="Chart instrument")).to_have_value("BANKNIFTY")
        page.get_by_role("button", name="1Y", exact=True).click()
        expect(page.get_by_role("button", name="1Y", exact=True)).to_have_attribute("aria-pressed", "true")
        page.get_by_role("button", name="Indicators", exact=True).click()
        page.get_by_label("SMA 20").check()
        page.get_by_role("button", name="Full-screen chart").click()
        expect(page.locator(".chart-full")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.locator(".chart-full")).to_have_count(0)
        page.locator(".radar-list button").first.click()
        expect(page.get_by_role("dialog")).to_be_visible()
        expect(page.get_by_text("Consensus score", exact=True)).to_be_visible()
        page.get_by_role("button", name="Close dialog").click()
        print("PASS dashboard, price chart, range, overlays, fullscreen and signal details")

        page.keyboard.press("Control+k")
        page.get_by_role("textbox", name="Search by company, symbol or index").fill("RELIANCE")
        page.keyboard.press("Enter")
        expect(page.get_by_role("heading", name="RELIANCE", exact=True)).to_be_visible()
        page.get_by_role("button", name="Technical analysis").click()
        expect(page.get_by_text("RSI 14", exact=True)).to_be_visible()
        page.get_by_role("button", name="Model lab").click()
        page.get_by_role("button", name="Evaluate model").click()
        expect(page.get_by_text("Logistic regression", exact=True)).to_be_visible(timeout=15000)
        print("PASS global search, stock research and walk-forward model")

        visit("/scanner", "Stock scanner")
        page.get_by_label("Preset").select_option("Bearish consensus")
        expect(page.get_by_text("Strong Buy", exact=True)).to_have_count(0)
        page.get_by_role("button", name="Export", exact=False).click()
        with page.expect_download() as download:
            page.get_by_role("button", name="XLSX", exact=True).click()
        assert download.value.suggested_filename.endswith(".xlsx")
        print("PASS scanner filters and Excel download")

        visit("/backtesting", "Backtesting lab")
        page.get_by_role("button", name="Run backtest").click()
        expect(page.get_by_role("heading", name="RELIANCE · EMA crossover")).to_be_visible(timeout=15000)
        page.get_by_role("button", name="Trade log").click()
        expect(page.get_by_text("Net P&L", exact=True)).to_be_visible()
        visit("/strategies", "Strategy builder")
        page.get_by_role("button", name="Add condition").click()
        expect(page.get_by_label("Condition 2 metric")).to_be_visible()
        page.get_by_label("Condition 2 metric").select_option("close")
        page.get_by_label("Condition 2 comparison").select_option("ema20")
        page.get_by_role("button", name="Run backtest").click()
        expect(page.get_by_role("heading", name="RELIANCE · Custom")).to_be_visible(timeout=15000)
        print("PASS historical backtest, trade history and no-code rules")

        visit("/portfolio", "Portfolio manager")
        page.get_by_role("button", name="Sign in", exact=True).click()
        page.get_by_role("button", name="Create an account", exact=True).click()
        page.get_by_label("Email address").fill(f"browser-{time.time_ns()}@example.test")
        page.get_by_label("Password", exact=False).fill("an-exclusive-test-password")
        page.get_by_role("button", name="Create account", exact=True).click()
        expect(page.get_by_role("textbox", name="Portfolio name")).to_be_visible()
        page.get_by_role("textbox", name="Portfolio name").fill("Integration account")
        page.get_by_role("button", name="Create portfolio").click()
        expect(page.get_by_role("heading", name="Integration account")).to_be_visible()
        page.get_by_role("button", name="Record transaction").click()
        expect(page.get_by_text("1 transaction(s) recorded.")).to_be_visible()
        expect(page.get_by_role("cell", name="RELIANCE", exact=True).first).to_be_visible()
        visit("/paper", "Paper trading")
        page.get_by_role("button", name="Submit virtual order").click()
        expect(page.get_by_text("Filled", exact=True)).to_be_visible()
        visit("/alerts", "Price alerts")
        page.get_by_role("button", name="Create alert").click()
        expect(page.get_by_text("Waiting", exact=True)).to_be_visible()
        print("PASS sign-in, portfolio transaction, paper fill and in-app thresholds")

        visit("/assistant", "Alpha AI")
        page.get_by_role("button", name="Compare TCS and Infosys").click()
        expect(page.get_by_role("button", name="Open INFY", exact=True)).to_be_visible()
        visit("/derivatives", "Derivatives lab")
        page.get_by_label("Strategy template").select_option("Iron condor")
        expect(page.get_by_role("combobox", name="Leg 4")).to_be_visible()
        visit("/risk", "Risk centre")
        expect(page.get_by_text("16 units", exact=True)).to_be_visible()
        visit("/connections", "Data connections")
        expect(page.get_by_role("heading", name="Implementation status")).to_be_visible()
        visit("/news", "News terminal")
        expect(page.locator(".article-list article").first).to_be_visible(timeout=35000)
        print("PASS sourced assistant, option payoff, risk sizing, status and live RSS")

        mobile = browser.new_page(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True,
                                  reduced_motion="reduce")
        mobile.goto(ORIGIN + "/", wait_until="domcontentloaded")
        expect(mobile.locator(".market-card")).to_have_count(4)
        assert mobile.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        mobile.get_by_role("button", name="Open navigation").click()
        expect(mobile.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Scanner", exact=True)).to_be_visible()
        mobile.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Scanner", exact=True).click()
        expect(mobile.get_by_role("heading", name="Stock scanner")).to_be_visible()
        assert not errors, errors
        print("PASS mobile layout and navigation; no browser page exceptions")
        browser.close()


if __name__ == "__main__":
    main()
