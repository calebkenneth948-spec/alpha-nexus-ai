"""Deterministic point-in-time research calculations."""
from datetime import date
from math import floor, sqrt

import numpy as np
from pydantic import BaseModel, Field, model_validator

VERSION = "consensus-1.0"
STRATEGIES = ("EMA crossover", "RSI reversal", "Donchian breakout", "Bollinger reversion", "Consensus", "Custom")


def ema(values, window):
    result = np.empty(len(values))
    result[0] = values[0]
    alpha = 2 / (window + 1)
    for i in range(1, len(values)):
        result[i] = result[i - 1] + alpha * (values[i] - result[i - 1])
    return result


def rolling(values, size, function=np.mean):
    result = np.full(len(values), np.nan)
    if len(values) >= size:
        result[size - 1:] = function(np.lib.stride_tricks.sliding_window_view(values, size), axis=1)
    return result


def wilder(values, window):
    result = np.full(len(values), np.nan)
    if len(values) < window:
        return result
    result[window - 1] = values[:window].mean()
    for i in range(window, len(values)):
        result[i] = ((window - 1) * result[i - 1] + values[i]) / window
    return result


def indicators(bars):
    close = np.array([bar["close"] for bar in bars])
    high = np.array([bar["high"] for bar in bars])
    low = np.array([bar["low"] for bar in bars])
    volume = np.array([bar["volume"] or 0 for bar in bars], dtype=float)
    change = np.diff(close, prepend=close[0])
    gains = wilder(np.maximum(change[1:], 0), 14)
    losses = wilder(np.maximum(-change[1:], 0), 14)
    rsi = np.pad(np.divide(100 * gains, gains + losses, out=np.full(len(gains), 50.),
                           where=(gains + losses) != 0), (1, 0), constant_values=np.nan)
    prior = np.roll(close, 1)
    prior[0] = close[0]
    atr = wilder(np.maximum.reduce([high - low, np.abs(high - prior), np.abs(low - prior)]), 14)
    ema20, ema50 = ema(close, 20), ema(close, 50)
    macd = ema(close, 12) - ema(close, 26)
    center, sd = rolling(close, 20), rolling(close, 20, np.std)
    roc = np.full(len(close), np.nan)
    roc[20:] = close[20:] / close[:-20] - 1
    avg_volume = rolling(volume, 20)
    relative_volume = np.divide(volume, avg_volume, out=np.full(len(volume), np.nan), where=avg_volume > 0)
    donchian_high = np.roll(rolling(high, 20, np.max), 1)
    donchian_low = np.roll(rolling(low, 20, np.min), 1)
    donchian_high[0] = donchian_low[0] = np.nan
    return {"close": close, "ema20": ema20, "ema50": ema50, "ema200": ema(close, 200),
            "rsi": rsi, "atr": atr, "macd": macd, "macd_signal": ema(macd, 9),
            "momentum": roc, "rvol": relative_volume, "top": donchian_high, "bottom": donchian_low,
            "upper": center + 2 * sd, "lower": center - 2 * sd}


def rounded(value, digits=2):
    return round(float(value), digits) if np.isfinite(value) else None


def market_regime(ind, i):
    spread = (ind["ema20"][i] / ind["ema50"][i] - 1) * 100
    volatility = ind["atr"][i] / ind["close"][i] * 100
    trend = "Bullish trend" if spread > 1 else "Bearish trend" if spread < -1 else "Range-bound"
    return trend, volatility


def evidence(ind, i):
    price = ind["close"][i]
    trend, volatility = market_regime(ind, i)
    trending = trend != "Range-bound"
    atr = max(ind["atr"][i], price * .002)
    signal = ind["macd"][i] - ind["macd_signal"][i]
    spread = (ind["ema20"][i] - ind["ema50"][i]) / atr
    impulse = (ind["rsi"][i] - 50) / 18
    breakout = 1 if price > ind["top"][i] else -1 if price < ind["bottom"][i] else 0
    reversion = 1 if price < ind["lower"][i] else -1 if price > ind["upper"][i] else 0
    return [
        ("Trend", "EMA 20/50", float(np.clip(spread / 2, -1, 1)), .48 if trending else .25,
         "Relative position of the 20 and 50 session exponential averages."),
        ("Momentum", "RSI & MACD", float(np.clip((impulse + signal / atr * 2) / 2, -1, 1)), .34 if trending else .22,
         "RSI and MACD share one weight to limit duplicated momentum evidence."),
        ("Price structure", "Donchian channel", breakout, .18 if trending else .15,
         "Close beyond the prior 20-session high or low."),
        ("Mean reversion", "Bollinger bands", reversion, 0 if trending else .38,
         "Close outside the two-standard-deviation band in a range-bound regime."),
    ], trend, volatility


def research(bars):
    if len(bars) < 60:
        return None
    indicators_ = indicators(bars)
    groups, trend, volatility = evidence(indicators_, -1)
    price = bars[-1]["close"]
    raw_score = sum(value * weight for _, _, value, weight, _ in groups)
    score = raw_score * (.75 if volatility > 5 else 1)
    label = ("Strong Buy" if score >= .63 else "Buy" if score >= .34 else
             "Strong Sell" if score <= -.63 else "Sell" if score <= -.34 else
             "Watchlist" if abs(score) >= .20 else "No trade")
    direction = 1 if "Buy" in label else -1 if "Sell" in label else 0
    atr = indicators_["atr"][-1]
    gap = atr * 1.5
    volume = indicators_["rvol"][-1]
    return {
        "label": label, "strength": round(abs(score) * 100), "direction": direction, "regime": trend,
        "day": bars[-1]["day"], "timeframe": "Daily", "version": VERSION, "holding": "3–15 sessions",
        "price": price, "entry": [rounded(price - .2 * atr), rounded(price + .2 * atr)] if direction else [],
        "stop": rounded(price - direction * gap) if direction else None,
        "targets": [rounded(price + direction * gap * rr) for rr in [1, 2, 3]] if direction else [],
        "rr": 2 if direction else None, "atr_pct": rounded(volatility), "rsi": rounded(indicators_["rsi"][-1]),
        "rvol": rounded(volume), "momentum": rounded(indicators_["momentum"][-1] * 100),
        "macd": rounded(indicators_["macd"][-1]), "ema20": rounded(indicators_["ema20"][-1]),
        "ema50": rounded(indicators_["ema50"][-1]),
        "range_high": rounded(indicators_["top"][-1]), "range_low": rounded(indicators_["bottom"][-1]),
        "notes": [{"group": group, "strategy": name, "score": rounded(value * 100, 0), "weight": round(weight * 100),
                   "text": description} for group, name, value, weight, description in groups],
        "invalidation": "Session close beyond the stop or a reversal in the consensus score."
                        if direction else "Wait for stronger alignment across independent evidence groups.",
    }


METRICS = ("rsi", "close", "ema20", "ema50", "ema200", "macd", "macd_signal", "rvol", "momentum")
OPERATORS = (">", "<", "crosses above", "crosses below")


class Condition(BaseModel):
    metric: str
    operator: str
    value: float = Field(allow_inf_nan=False)
    reference: str | None = None
    negate: bool = False

    @model_validator(mode="after")
    def valid(self):
        if self.metric not in METRICS or self.operator not in OPERATORS or (
            self.reference is not None and self.reference not in METRICS
        ):
            raise ValueError("Unsupported metric or operator")
        return self


class Backtest(BaseModel):
    symbol: str = Field(max_length=32)
    strategy: str = "EMA crossover"
    start: date
    end: date
    capital: float = Field(default=100000, gt=0, le=1e10)
    risk: float = Field(default=1, gt=0, le=100)
    stop: float = Field(default=3, gt=0, lt=100)
    target: float = Field(default=6, gt=0, le=300)
    brokerage: float = Field(default=3, ge=0, le=100)
    slippage: float = Field(default=5, ge=0, le=500)
    stt: float = Field(default=10, ge=0, le=100)
    exchange: float = Field(default=.297, ge=0, le=100)
    gst: float = Field(default=18, ge=0, le=100)
    stamp: float = Field(default=1.5, ge=0, le=100)
    fee_effective: date = date(2024, 10, 1)
    combine: str = "AND"
    conditions: list[Condition] = Field(default_factory=list, max_length=12)

    @model_validator(mode="after")
    def valid(self):
        if self.strategy not in STRATEGIES or self.start >= self.end or self.combine not in {"AND", "OR"}:
            raise ValueError("Invalid strategy, date range, or logic")
        if self.strategy == "Custom" and not self.conditions:
            raise ValueError("A custom strategy needs at least one condition")
        return self


def condition_is_met(ind, condition, i):
    metric = ind[condition.metric][i]
    prior = ind[condition.metric][i - 1]
    target = ind[condition.reference][i] if condition.reference else condition.value
    prior_target = ind[condition.reference][i - 1] if condition.reference else condition.value
    if not all(np.isfinite(x) for x in [metric, prior, target, prior_target]):
        return False
    by_operator = {">": metric > target, "<": metric < target,
                   "crosses above": metric > target and prior <= prior_target,
                   "crosses below": metric < target and prior >= prior_target}
    return bool(by_operator[condition.operator]) != condition.negate


def decision(ind, config, i):
    c, rsi = ind["close"], ind["rsi"]
    if config.strategy == "Custom":
        matches = [condition_is_met(ind, item, i) for item in config.conditions]
        entry = all(matches) if config.combine == "AND" else any(matches)
        return entry, False
    if config.strategy == "EMA crossover":
        fast, slow = ind["ema20"], ind["ema50"]
        return fast[i] > slow[i] and fast[i - 1] <= slow[i - 1], fast[i] < slow[i]
    if config.strategy == "RSI reversal":
        return rsi[i - 1] <= 30 < rsi[i], rsi[i] > 60
    if config.strategy == "Donchian breakout":
        return c[i] > ind["top"][i], c[i] < ind["bottom"][i]
    if config.strategy == "Bollinger reversion":
        return c[i] < ind["lower"][i], c[i] > (ind["upper"][i] + ind["lower"][i]) / 2
    groups, _, _ = evidence(ind, i)
    score = sum(value * weight for _, _, value, weight, _ in groups)
    return score >= .34, score < 0


def fee_rate(config, buy):
    return (config.brokerage + config.exchange + config.stt +
            (config.brokerage + config.exchange) * config.gst / 100 + (config.stamp if buy else 0)) / 10000


def backtest(bars, config, benchmark):
    indices = [i for i, b in enumerate(bars) if i >= 59 and str(config.start) <= b["day"] <= str(config.end)]
    if len(indices) < 3:
        raise ValueError("Select a range with at least three sessions after the 60-bar warm-up.")
    ind = indicators(bars)
    equity, trades = [], []
    cash = config.capital
    units, entry, committed, entry_day = 0, 0., 0., ""
    pending_buy = pending_sell = False
    slip = config.slippage / 10000
    buy_fee, sell_fee = fee_rate(config, True), fee_rate(config, False)
    high_water = cash
    for i in indices:
        bar = bars[i]
        day, open_, high, low, close = (bar[k] for k in ("day", "open", "high", "low", "close"))
        if not units and pending_buy and i != indices[-1]:
            entry = open_ * (1 + slip)
            available_volume = [b["volume"] for b in bars[i-20:i] if b["volume"] is not None]
            max_liquid = floor(float(np.median(available_volume)) * .01) if available_volume else float("inf")
            units = min(floor(cash / (entry * (1 + buy_fee))),
                        floor(cash * config.risk / (config.stop * entry)), max_liquid)
            if units:
                committed = units * entry * (1 + buy_fee)
                entry_day = day
                cash -= committed
        if units:
            stop = entry * (1 - config.stop / 100)
            target = entry * (1 + config.target / 100)
            exit_price, reason = None, ""
            if pending_sell:
                exit_price, reason = open_, "Strategy exit"
            elif open_ <= stop:
                exit_price, reason = open_, "Gap through stop"
            elif open_ >= target:
                exit_price, reason = target, "Target"
            elif low <= stop:
                exit_price, reason = stop, "Stop"
            elif high >= target:
                exit_price, reason = target, "Target"
            elif i == indices[-1]:
                exit_price, reason = close, "End of test"
            if exit_price is not None:
                fill = exit_price * (1 - slip)
                proceeds = units * fill * (1 - sell_fee)
                cash += proceeds
                trades.append({"entry_day": entry_day, "exit_day": day, "entry": round(entry, 2),
                               "exit": round(fill, 2), "quantity": units, "reason": reason,
                               "pnl": round(proceeds - committed, 2)})
                units = 0
        account = cash + units * close
        high_water = max(high_water, account)
        equity.append({"day": day, "value": round(account, 2), "drawdown": round((account / high_water - 1) * 100, 3)})
        pending_buy, pending_sell = decision(ind, config, i)
    values = np.array([config.capital, *(x["value"] for x in equity)])
    daily_returns = np.diff(values) / values[:-1]
    prior = config.capital
    months = {}
    for mark in equity:
        months[mark["day"][:7]] = mark["value"]
    for month, value in months.items():
        months[month] = round((value / prior - 1) * 100, 3)
        prior = value
    result = values[-1] / config.capital - 1
    cagr = (1 + result) ** (252 / len(indices)) - 1
    std = daily_returns.std()
    downside = sqrt(float(np.minimum(daily_returns, 0).dot(np.minimum(daily_returns, 0))) / len(daily_returns))
    drawdown = min(row["drawdown"] for row in equity)
    wins = [t["pnl"] for t in trades if t["pnl"] > 0]
    losses = [t["pnl"] for t in trades if t["pnl"] < 0]
    rates = {r["day"]: r["close"] for r in benchmark}
    paired = [(x["value"], rates[x["day"]]) for x in equity if x["day"] in rates]
    beta = alpha = benchmark_return = None
    if len(paired) > 2:
        e, b = np.array(paired).T
        actual, benchmark_daily = np.diff(e) / e[:-1], np.diff(b) / b[:-1]
        benchmark_return = rounded((b[-1] / b[0] - 1) * 100)
        if benchmark_daily.var():
            beta_raw = np.cov(actual, benchmark_daily, ddof=0)[0, 1] / benchmark_daily.var()
            beta = rounded(beta_raw)
            alpha = rounded((actual.mean() - beta_raw * benchmark_daily.mean()) * 252 * 100)
    metrics = {"Return": rounded(result * 100), "CAGR": rounded(cagr * 100),
               "Volatility": rounded(std * sqrt(252) * 100), "Sharpe": rounded(daily_returns.mean() / std * sqrt(252)) if std else None,
               "Sortino": rounded(daily_returns.mean() / downside * sqrt(252)) if downside else None, "Max drawdown": drawdown,
               "Calmar": rounded(cagr / (-drawdown / 100)) if drawdown else None, "Trades": len(trades),
               "Win rate": round(len(wins) / len(trades) * 100, 2) if trades else None,
               "Loss rate": round(len(losses) / len(trades) * 100, 2) if trades else None,
               "Profit factor": round(sum(wins) / -sum(losses), 2) if losses else None,
               "Average winner": rounded(np.mean(wins)) if wins else None, "Average loser": rounded(np.mean(losses)) if losses else None,
               "Value per trade": rounded(np.mean([t["pnl"] for t in trades])) if trades else None,
               "Benchmark return": benchmark_return, "Beta": beta, "Alpha": alpha}
    return {"metrics": metrics, "equity": equity, "months": months, "trades": trades,
            "first": equity[0]["day"], "last": equity[-1]["day"],
            "assumptions": ["Long-only. Signals are evaluated at the close and trade at the next daily open.",
                            "Stop takes precedence when both intrabar levels are hit. Gap stops use the session open.",
                            "Entry size is capped at 1% of trailing 20-session median equity volume, when available.",
                            "Fee inputs apply uniformly over the run. Raw archive prices can contain corporate-action gaps.",
                            "Index runs use a theoretical index-price proxy. No account-level or income taxes are modelled."]}


def model_research(bars):
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score, brier_score_loss
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    if len(bars) < 315:
        raise ValueError("At least 315 daily observations are required.")
    ind = indicators(bars)
    close = ind["close"]
    x = np.column_stack([ind["rsi"] / 100, ind["momentum"], ind["atr"] / close,
                         ind["ema20"] / ind["ema50"] - 1, (ind["macd"] - ind["macd_signal"]) / close])
    x = x[59:]
    y = (close[60:] > close[59:-1]).astype(int)
    train_end, validation_end = int(len(y) * .60), int(len(y) * .80)
    candidates = []
    for regularization in [.05, .2, 1.0, 5.0]:
        estimator = make_pipeline(StandardScaler(), LogisticRegression(C=regularization, max_iter=500))
        estimator.fit(x[:train_end - 1], y[:train_end - 1])
        forecast = estimator.predict_proba(x[train_end:validation_end - 1])[:, 1]
        candidates.append((brier_score_loss(y[train_end:validation_end - 1], forecast), regularization))
    validation_brier, chosen = min(candidates)
    truth, forecast = [], []
    for origin in range(validation_end, len(y), 21):
        estimator = make_pipeline(StandardScaler(), LogisticRegression(C=chosen, max_iter=500))
        estimator.fit(x[:origin - 1], y[:origin - 1])
        forecast.extend(estimator.predict_proba(x[origin:min(origin + 21, len(y))])[:, 1])
        truth.extend(y[origin:min(origin + 21, len(y))])
    return {"model": "Logistic regression", "training": train_end - 1,
            "validation": validation_end - train_end - 1, "testing": len(truth),
            "accuracy": rounded(accuracy_score(truth, np.array(forecast) >= .5) * 100),
            "brier": rounded(brier_score_loss(truth, forecast), 4), "validation_brier": rounded(validation_brier, 4),
            "from": bars[59]["day"], "to": bars[-1]["day"],
            "method": "Chronological 60/20/20 split, one-observation boundary purge and 21-session expanding walk-forward test."}


def track_signal(signal, bars):
    """Evaluate an issued EOD signal after the first eligible session open."""
    direction, price = signal["direction"], None
    if not direction:
        return {"outcome": "No trade", "entry": None, "exit": None, "net": None}
    entry_low, entry_high = signal["entry"]
    stop = signal["stop"]
    target = signal["targets"][1]
    entry_day = exit_day = None
    outcome, net = "Watching entry", None
    hit = 0
    entry_index = next((i for i, b in enumerate(bars[:3]) if entry_low <= b["open"] <= entry_high), None)
    if entry_index is None:
        if len(bars) >= 3:
            outcome = "Entry expired"
    else:
        entry_day = bars[entry_index]["day"]
        price = bars[entry_index]["open"]
        outcome = "Open"
        for i, bar in enumerate(bars[entry_index:entry_index + 15]):
            open_, low, high = (bar[key] for key in ("open", "low", "high"))
            worst = low if direction > 0 else high
            best = high if direction > 0 else low
            fill = None
            if (worst - stop) * direction <= 0:
                fill = open_ if (open_ - stop) * direction <= 0 else stop
                outcome = "Stop triggered"
            else:
                hit = max(hit, sum((best - level) * direction >= 0 for level in signal["targets"]))
                if (best - target) * direction >= 0:
                    fill, outcome = target, "Target 2 achieved"
                elif i == 14:
                    fill, outcome = bar["close"], "Holding period expired"
            if fill is not None:
                exit_day = bar["day"]
                net = rounded(((fill / price - 1) * direction - .004) * 100)
                break
    return {"outcome": outcome, "entry": entry_day, "exit": exit_day, "net": net,
            "entry_price": price, "target_hit": min(hit, 2)}


def holdings_risk(holdings, history, benchmark):
    """Estimate fixed-weight historical portfolio risk over jointly observed sessions."""
    dates = sorted(set.intersection(*(set(series) for series in history.values()))) if history else []
    dates = dates[-253:]
    size = sum(x["value"] for x in holdings)
    if len(dates) < 61 or not size:
        return None
    symbols = [x["symbol"] for x in holdings]
    prices = np.array([[history[symbol][day] for day in dates] for symbol in symbols])
    equity_returns = np.diff(prices) / prices[:, :-1]
    weights = np.array([x["value"] / size for x in holdings])
    returns = weights.dot(equity_returns)
    q = float(np.quantile(returns, .05))
    expected_shortfall = float(returns[returns <= q].mean())
    curve = np.cumprod(np.r_[1., 1 + returns])
    drawdown = np.min(curve / np.maximum.accumulate(curve) - 1)
    beta = None
    bench = [(i, benchmark[day]) for i, day in enumerate(dates) if day in benchmark]
    pairs = [(returns[right[0] - 1], right[1] / left[1] - 1)
             for left, right in zip(bench, bench[1:]) if right[0] == left[0] + 1]
    if len(pairs) >= 60:
        aligned, index = np.array(pairs).T
        if index.var():
            beta = rounded(np.cov(aligned, index, ddof=0)[0, 1] / index.var())
    correlation = np.eye(len(symbols))
    for i in range(len(symbols)):
        for j in range(i):
            meaningful = equity_returns[i].std() and equity_returns[j].std()
            correlation[j, i] = correlation[i, j] = np.corrcoef(equity_returns[i], equity_returns[j])[0, 1] if meaningful else np.nan
    return {"symbols": symbols, "correlation": [[rounded(value) for value in row] for row in correlation],
            "first": dates[0], "last": dates[-1], "observations": len(returns), "value_at_risk": rounded(max(0, -q) * size),
            "expected_shortfall": rounded(max(0, -expected_shortfall) * size), "volatility": rounded(returns.std() * sqrt(252) * 100),
            "beta": beta, "drawdown": rounded(drawdown * 100), "largest_weight": rounded(weights.max() * 100)}
