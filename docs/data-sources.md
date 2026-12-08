# Data sources and activation

## Historical preview

The owner-only preview uses an attributed historical snapshot with an aligned session cutoff of 30 April 2021. It contains 50 equity symbols and 10 index or volatility series, with varying listing dates and history from 2015 onward. The database imports validated daily OHLC and source volume when supplied. The 30 April breadth calculation uses 49 equities. The INFRATEL record is retained for provenance, but has no bars in the imported window and is excluded from the quoted universe. Older or missing observations may still appear in stock research.

- Equity OHLCV and historical instrument metadata from Rohan Rao’s **NIFTY-50 Stock Market Data (2000–2021)**. The catalogue lists CC0. [Equity dataset](https://www.kaggle.com/datasets/rohanrao/nifty50-stock-market-data)
- Index OHLC from Debashis Das’s **Stock Market Index Data India (1990–2022)**. The catalogue lists CC0 and the uploader disclaims ownership of underlying exchange data. India VIX daily OHLC is aggregated from the source’s India VIX minute file, with the first open, extreme high and low, and final close. [Index dataset](https://www.kaggle.com/datasets/debashis74017/stock-market-index-data-india-1990-2022)
- The underlying prices originate with the National Stock Exchange as described by the archive publishers. Verify applicable exchange terms and permissions for your intended retention, redistribution or production use. The source archive includes the importer and provenance, and leaves acquisition of price files to the operator.

Acquire the two dataset ZIP files from their catalogue pages. Then build and import the local archive:

```sh
python -m backend.seed /path/to/equities.zip /path/to/indices.zip
```

The command writes `data/archive.json.gz`. The service imports it when its historical candle table is empty. `ALPHA_ARCHIVE` can point to a different authorised archive in the same format. Keep historical metadata and corporate actions consistent with the data used for research.

The Railway build can include an equity-only snapshot from version 15 of Rohan Rao’s CC0 dataset with `ALPHA_SEED_OPEN_EQUITIES=1`. It uses the same dates and preserves the source label for each series. The archive is served through signed-in market research routes. The public deployment can chart its 49 equities as of 30 April 2021.

## Broker end-of-day data

Upstox historical candles use the official v3 endpoint and an authorised bearer token. The integration requires permissions for the mapped instruments, a durable Fernet key, a user session and outbound connectivity to api.upstox.com. The server requests approximately two years of daily bars per instrument. Funded and paper orders are separate from this read-only connection. Use **Data connections** to save or replace a token, choose an instrument and synchronise. The scheduled worker rechecks previously synced instruments in batches of up to 20, oldest checked first. Adjust or disable the interval using `ALPHA_UPSTOX_REFRESH_MINUTES`.

Completed candles are required. The freshness check requires the latest expected weekday session and uses 15:35 India time as the cutoff for the current day. An exchange holiday or unusual session may conservatively pause signals until new data arrives. Connection failure immediately suppresses that instrument’s broker signal. Previously issued research remains in its private forward log. [Upstox historical API](https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/) · [Upstox authentication](https://upstox.com/developer/api-documentation/authentication/)

## Zerodha Kite Connect

Authorise in Zerodha after saving the Kite app credentials to the encrypted server vault. Register the exact callback URL shown in the current Alpha Nexus preview. API secrets are entered in the application settings and never in chat. A market-data plan is needed for the quote feed and historical candles. In the Live market panel, exchange timestamps distinguish recent quotes from the last available mark. During live sessions, streamed ticks build a partial minute candle until the next minute begins. Personal broker quotes stay scoped to the signed-in Alpha Nexus workspace. [Authentication](https://kite.trade/docs/connect/v3/user/) · [Market data feed](https://kite.trade/docs/connect/v3/websocket/) · [Plan details](https://kite.trade/)

The site syncs completed Zerodha daily candles on request. A provider connection failure suppresses the relevant broker EOD signal. Annual archive scans and historical paper fills keep their source labels.

## Official announcements

The server polls official RSS every five minutes and links to the original releases. A WebSocket publishes a refresh event. The frontend also polls as a fallback. RSS metadata includes publisher, headline, publication time when supplied, source description and original URL. Identical normalised headlines are deduplicated. Commercial news, social sentiment and real-time quote streams are separate integrations.

- [Reserve Bank of India press release RSS](https://rbi.org.in/pressreleases_rss.xml)
- [Securities and Exchange Board of India RSS](https://www.sebi.gov.in/sebirss.xml)
