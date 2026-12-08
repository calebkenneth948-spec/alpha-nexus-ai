# Research methodology

## Signal consensus

Each observation uses only candles through the labelled close. The grouped score combines EMA 20/50 spread adjusted by ATR, shared RSI/MACD momentum evidence, a prior 20-session Donchian channel and Bollinger reversion. EMA trends above or below a 1% spread increase trend and momentum weight, while range-bound regimes raise mean-reversion weight. ATR above 5% reduces the score magnitude. Strong directional labels use a score magnitude of at least 0.63, standard labels at least 0.34, Watchlist at least 0.20 and No trade for other results. The displayed 0–100 strength measures evidence. It does not express a probability.

Directional signal levels use close ± 0.2 ATR for the entry zone, a stop 1.5 ATR away and targets 1, 2 and 3 times this stop distance. Risk–reward of 2 refers to the second target and the reference close. Signal explanations expose each component, weight and contribution direction.

Archived snapshot signals are generated with an archive label and held in an append-only log. Fresh broker EOD signals are recorded at issue time in a private log. Forward tracking excludes sessions that opened before issuance, looks for an open in the entry zone over the first three eligible sessions, then checks the stop or second target over 15 observed sessions. When both levels print, the stop takes precedence. Return is directional after an illustrative 40 bps round-trip cost. A directional research result does not establish order or short-sale eligibility.

## Backtesting

Available daily long rules include EMA crossover, RSI reversal, Donchian breakout, Bollinger reversion, consensus and configurable combination rules. Invalid rules fail validation. Signals at the close can fill at the next daily open. Positions use the lesser of stop-distance risk, available cash and 1% of trailing 20-session median recorded volume when available. A stop triggers before a target if both appear in the same bar. Gap stops fill at the open and the simulator applies adverse slippage. Data ending with an open position is closed at the last available close.

The fee preset is illustrative. The effective date is a run label and the chosen parameters are applied uniformly. Specify your historical brokerage, STT, exchange charges, GST, stamp duty and slippage before using the estimates. Mandatory charges, taxes, venue rules and contract costs can vary. The service does not infer a fee schedule from regulatory history. Raw prices may show corporate-action gaps and missing sessions. Index tests use a theoretical synthetic price exposure to the actual index data.

Risk-free rate is zero for the displayed Sharpe, Sortino and benchmark alpha. Annualisation uses 252 sessions. Benchmark beta and alpha use matching observations. Simulation returns and drawdown assume recorded bar prices and the selected execution rules.

## ML evaluation

Five point-in-time features feed a standardised logistic classifier for whether the next observed close is higher. The train, validation and test slices are chronological. Boundary observations are purged, preprocessing fits only training observations, and regularisation selection uses validation Brier score. The last 20% is evaluated in 21-session expanding walk-forward blocks, with prior labels available at each origin. Accuracy and Brier scores are reported on the historical test segment. Point probabilities are withheld because no deployed prediction calibration has been established.

The archive reflects its publisher’s historical instrument list and can contain survivorship and selection bias. The implementation does not reconstruct changes in membership, adjusted prices or delisted securities.

## Portfolios, derivatives and paper

Weighted-average entry costs include manually recorded fees. A holding is marked only when a close exists on or after its latest recorded transaction date. Source-derived risk uses up to 252 shared daily returns for priced holdings and applies current marked weights. VaR and expected shortfall use the historical 5% return tail. Volatility is annualised; beta uses aligned Nifty 50 observations. Correlation estimates exclude unavailable pairs.

Option payoff combines manually entered premiums and intrinsic values at one expiry with a user-selected contract multiplier. Profit and loss extrema are evaluated at strikes, the zero boundary and the upper-tail slope. Real margin, liquidity, execution and early assignment require additional data.

Paper replay fills in a bounded historical window, checks cash and holdings atomically, preserves the order record and estimates slippage and fees. Market and stop orders receive 5 bps adverse slippage. A limit fill cannot be worse than its limit. The simulator caps submitted quantity at 1% of recorded fill-session volume and uses a flat fee estimate per side. Replay access does not place live orders.
