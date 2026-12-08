import math
import os
import re
from datetime import date, datetime, timedelta
from email.utils import parsedate_to_datetime
from html import unescape
from urllib.parse import quote, urlparse
from zoneinfo import ZoneInfo

import httpx
from cryptography.fernet import Fernet
from defusedxml.ElementTree import fromstring

UPSTOX = "https://api.upstox.com"
IST = ZoneInfo("Asia/Kolkata")
FEEDS = {
    "SEBI": "https://www.sebi.gov.in/sebirss.xml",
    "RBI": "https://rbi.org.in/pressreleases_rss.xml",
}


def vault():
    key = os.getenv("ALPHA_FERNET_KEY")
    return Fernet(key.encode()) if key else None


def fetch_daily(instrument, token):
    today = datetime.now(IST).date()
    path = f"/v3/historical-candle/{quote(instrument, safe='')}/days/1/{today}/{today - timedelta(days=740)}"
    with httpx.Client(timeout=12) as client:
        response = client.get(UPSTOX + path, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
        response.raise_for_status()
        payload = response.json()
    if payload.get("status") != "success":
        raise ValueError("Provider did not return candles")
    return validate_provider_bars(payload["data"]["candles"])


def validate_provider_bars(rows):
    result = {}
    now = datetime.now(IST)
    for ts, open_, high, low, close, volume, *_ in rows:
        day = date.fromisoformat(ts[:10])
        prices = [float(x) for x in (open_, high, low, close)]
        if day > now.date() or (day == now.date() and (now.hour, now.minute) < (15, 35)):
            continue
        if not all(math.isfinite(x) and x > 0 for x in prices) or high < max(prices) or low > min(prices):
            continue
        result[day.isoformat()] = (day.isoformat(), *prices, int(volume) if volume is not None else None)
    if not result:
        raise ValueError("Provider returned no valid completed bars")
    return list(result.values())


def fetch_feed(source, url):
    with httpx.Client(timeout=9, follow_redirects=True) as client:
        response = client.get(url)
        response.raise_for_status()
    if len(response.content) > 2_000_000:
        raise ValueError("RSS response exceeded 2 MB")
    articles = []
    for item in fromstring(response.content).findall(".//item")[:40]:
        headline = item.findtext("title", "").strip()
        link = item.findtext("link", "").strip()
        if not headline or urlparse(link).scheme not in {"http", "https"}:
            continue
        try:
            publication = parsedate_to_datetime(item.findtext("pubDate", "")).isoformat()
        except (ValueError, TypeError):
            publication = None
        description = unescape(re.sub("<[^>]+>", " ", item.findtext("description", ""))).strip()[:420]
        articles.append({
            "headline": headline, "source": source, "url": link, "published": publication,
            "summary": description if description != headline else "",
            "category": "Regulatory disclosure" if source == "SEBI" else "Central bank release",
        })
    return articles
