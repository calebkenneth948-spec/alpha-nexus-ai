PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL COLLATE NOCASE, password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'researcher' CHECK(role IN ('researcher','admin')), created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS instruments (
  symbol TEXT PRIMARY KEY, name TEXT NOT NULL, sector TEXT NOT NULL, kind TEXT NOT NULL, provider_key TEXT, source TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS candles (
  symbol TEXT NOT NULL REFERENCES instruments(symbol), day TEXT NOT NULL, open REAL NOT NULL,
  high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume INTEGER,
  PRIMARY KEY(symbol,day)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS provider_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, encrypted_token TEXT NOT NULL,
  state TEXT NOT NULL, checked TEXT
);
CREATE TABLE IF NOT EXISTS provider_candles (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, symbol TEXT NOT NULL REFERENCES instruments(symbol),
  day TEXT NOT NULL, open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
  volume INTEGER, PRIMARY KEY(user_id,symbol,day)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS signal_log (
  symbol TEXT NOT NULL, day TEXT NOT NULL, strategy_version TEXT NOT NULL, data_mode TEXT NOT NULL,
  created TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(symbol,day,strategy_version,data_mode)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS portfolios (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, UNIQUE(user_id,name)
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY, portfolio_id INTEGER NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL REFERENCES instruments(symbol), day TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('Buy','Sell')), quantity INTEGER NOT NULL CHECK(quantity>0),
  price REAL NOT NULL CHECK(price>0), fee REAL NOT NULL CHECK(fee>=0)
);
CREATE TABLE IF NOT EXISTS paper_accounts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  cash REAL NOT NULL, initial_cash REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS paper_orders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL REFERENCES instruments(symbol), side TEXT NOT NULL CHECK(side IN ('Buy','Sell')),
  quantity INTEGER NOT NULL CHECK(quantity>0), order_type TEXT NOT NULL, trigger REAL, placed TEXT NOT NULL,
  status TEXT NOT NULL, fill_day TEXT, fill_price REAL, fee REAL
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL REFERENCES instruments(symbol), relation TEXT NOT NULL, level REAL NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS saved_rules (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, name TEXT NOT NULL, configuration TEXT NOT NULL, UNIQUE(user_id,kind,name)
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, action TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS provider_series (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL REFERENCES instruments(symbol), state TEXT NOT NULL, checked TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'upstox', PRIMARY KEY(user_id,symbol)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS forward_signals (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL REFERENCES instruments(symbol),
  day TEXT NOT NULL, strategy_version TEXT NOT NULL, created TEXT NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(user_id,symbol,day,strategy_version)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS forward_results (
  user_id INTEGER NOT NULL, symbol TEXT NOT NULL, day TEXT NOT NULL, strategy_version TEXT NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(user_id,symbol,day,strategy_version),
  FOREIGN KEY(user_id,symbol,day,strategy_version) REFERENCES forward_signals(user_id,symbol,day,strategy_version) ON DELETE CASCADE
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS kite_credentials (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  encrypted_app TEXT NOT NULL,
  encrypted_access TEXT,
  expires INTEGER,
  state_hash TEXT,
  state_expires INTEGER
);
