"""Import the attributed, third-party historical research archives."""
import csv
import gzip
import hashlib
import io
import json
import sys
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from urllib.request import urlopen

ARCHIVE_DATE = "2021-04-30"
MIN_DATE = "2015-01-01"
ROOT = Path(__file__).resolve().parents[1]
EQUITY_SOURCE = "Kaggle · Rohan Rao / NSE historical"
INDEX_SOURCE = "Kaggle · Debashis Das / NSE historical"
EQUITY_URL = ("https://www.kaggle.com/api/v1/datasets/download/"
              "rohanrao/nifty50-stock-market-data?datasetVersionNumber=15")
EQUITY_SHA256 = "d7b57b118e0c7702a46bbfce5446cdd5cc970d3615f42d29d968c90420e46df3"
INDEX_FILES = {
    "NIFTY50": ("NIFTY 50", "Benchmark"),
    "BANKNIFTY": ("NIFTY BANK", "Banking"),
    "NIFTYIT": ("NIFTY IT", "Technology"),
    "NIFTYMIDCAP": ("NIFTY MIDCAP 100", "Mid-cap"),
    "NIFTYAUTO": ("NIFTY AUTO", "Automobile"),
    "NIFTYPHARMA": ("NIFTY PHARMA", "Healthcare"),
    "NIFTYFMCG": ("NIFTY FMCG", "Consumer goods"),
    "NIFTYMETAL": ("NIFTY METAL", "Metals"),
    "NIFTYENERGY": ("NIFTY ENERGY", "Energy"),
}


def rows(archive, name):
    return csv.DictReader(io.TextIOWrapper(archive.open(name), encoding="utf-8-sig"))


def candle(row, date, volume=None):
    try:
        values = [float(row[key].replace(",", "")) for key in ("Open", "High", "Low", "Close")]
        if min(values) <= 0 or values[1] < max(values) or values[2] > min(values):
            return None
        return [date, *values, int(float(volume)) if volume else None]
    except (ValueError, TypeError):
        return None


def equity_history(equity):
    result = []
    for meta in rows(equity, "stock_metadata.csv"):
        symbol = meta["Symbol"]
        bars = [
            candle(row, row["Date"], row["Volume"])
            for row in rows(equity, symbol.replace("&", "") + ".csv")
            if MIN_DATE <= row["Date"] <= ARCHIVE_DATE
        ]
        result.append({
            "symbol": symbol, "name": meta["Company Name"], "sector": meta["Industry"].title(),
            "type": "Equity", "key": "NSE_EQ|" + meta["ISIN Code"], "source": EQUITY_SOURCE,
            "bars": sorted({x[0]: x for x in bars if x}.values()),
        })
    return result


def write_archive(result, destination):
    Path(destination).parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(destination, "wt", encoding="utf-8") as target:
        json.dump(result, target, separators=(",", ":"))
    print(f"{len(result)} instruments, {sum(len(item['bars']) for item in result):,} validated daily bars")


def download_equities(destination):
    with urlopen(EQUITY_URL, timeout=30) as response:
        payload = response.read(25 * 1024 * 1024)
    if hashlib.sha256(payload).hexdigest() != EQUITY_SHA256:
        raise ValueError("The published equity dataset did not match the pinned version.")
    with zipfile.ZipFile(io.BytesIO(payload)) as equity:
        write_archive(equity_history(equity), destination)


def build(equities, indices, destination):
    with zipfile.ZipFile(equities) as equity, zipfile.ZipFile(indices) as index:
        result = equity_history(equity)
        for symbol, (label, sector) in INDEX_FILES.items():
            bars = []
            for row in rows(index, label + "_Data.csv"):
                day = datetime.strptime(row["Date"], "%d %b %Y").date().isoformat()
                if MIN_DATE <= day <= ARCHIVE_DATE:
                    bars.append(candle(row, day))
            result.append({
                "symbol": symbol, "name": label, "sector": sector, "type": "Index",
                "key": {"NIFTY50": "NSE_INDEX|Nifty 50", "BANKNIFTY": "NSE_INDEX|Nifty Bank",
                        "NIFTYIT": "NSE_INDEX|Nifty IT"}.get(symbol), "source": INDEX_SOURCE,
                "bars": sorted({x[0]: x for x in bars if x}.values()),
            })
        sessions = defaultdict(list)
        for row in rows(index, "INDIA VIX_minute.csv"):
            day = row["date"][:10]
            if MIN_DATE <= day <= ARCHIVE_DATE:
                sessions[day].append([float(row[k]) for k in ("open", "high", "low", "close")])
        result.append({
            "symbol": "INDIAVIX", "name": "INDIA VIX", "sector": "Volatility", "type": "Index",
            "key": "NSE_INDEX|India VIX", "source": INDEX_SOURCE,
            "bars": [[d, v[0][0], max(b[1] for b in v), min(b[2] for b in v), v[-1][3], None]
                     for d, v in sorted(sessions.items())],
        })
    write_archive(result, destination)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--download-equities":
        download_equities(sys.argv[2])
    else:
        build(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else ROOT / "data" / "archive.json.gz")
