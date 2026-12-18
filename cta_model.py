"""Daily trend-following proxy for US equity indices. No trades or fund positions."""
import math
import statistics
from datetime import date

SYMBOLS = {"SPX": "^GSPC", "NDX": "^NDX", "RUT": "^RUT", "SOX": "^SOX"}
PAIRS = ((5, 50, .20), (20, 120, .35), (50, 200, .45))
TARGET = .15
DECAY = .94
SESSIONS = 252
HORIZONS = (5, 21)
WARMUP = max(slow for _, slow, _ in PAIRS)
RANK_DAYS = 260
NEUTRAL = 10  # percentage points
LIMIT = 2


def changes(x):
    return [b / a - 1 for a, b in zip(x, x[1:])]


def volatility(returns):
    """Annualized RMS with a zero prior and at least 199 observations before use."""
    variance = 0.
    result = [0.]
    for r in returns:
        variance = DECAY * variance + (1 - DECAY) * r * r
        result.append(math.sqrt(variance * SESSIONS))
    return result


def position(window, vol):
    """Take the trailing observations only. Input volatility is a fraction, output in %."""
    scale = min(LIMIT, TARGET / vol) if vol else LIMIT
    width = vol * math.sqrt(5 / SESSIONS)
    signals = []
    for fast, slow, weight in PAIRS:
        a = statistics.fmean(window[-fast:])
        b = statistics.fmean(window[-slow:])
        signal = math.tanh((a / b - 1) / width) if width else 0.
        signals.append(dict(fast=fast, slow=slow, weight=weight, fastMA=a, pivot=b,
                            gap=(window[-1]/b-1)*100, signal=100*signal))
    net = sum(s["signal"] * s["weight"] for s in signals) * scale
    return max(-100., min(100., net)), scale, signals


def percentile(values):
    """Midrank of the last observation on the inclusive scale [0, 100]."""
    current = values[-1]
    below = sum(v < current for v in values)
    return 100 * (below + (values.count(current)-1)/2) / (len(values)-1)


def scenario(window, vol, current, horizon, shock):
    """Evenly spaced log-price path. Hold today's risk estimate constant to isolate price."""
    end = window[-1] * (1 + shock)
    if end <= 0:
        raise ValueError("nonpositive scenario")
    path = [window[-1] * (1 + shock)**(i / horizon) for i in range(1, horizon+1)]
    future = position(window + path, vol)[0]
    return dict(move=round(100*shock, 4), price=round(end, 2),
                exposure=round(future, 4), delta=round(future-current, 4))


def regime(net):
    return "long" if net >= NEUTRAL else "short" if net <= -NEUTRAL else "flat"


def evidence(closes, nets, h, anchor):
    """Disjoint intervals on a stable trading-day grid. No partial or overlapping windows."""
    def stats(values):
        return dict(n=len(values),
                    win=round(100*sum(x > 0 for x in values)/len(values), 2) if values else None,
                    median=round(statistics.median(values), 4) if values else None)
    groups = {key: [] for key in ("long", "flat", "short", "all")}
    for i in range(anchor % h, len(nets)-h, h):
        change = (closes[i+h]/closes[i] - 1)*100
        groups[regime(nets[i])].append(change)
        groups["all"].append(change)
    return {key: stats(values) for key, values in groups.items()}


def model(closes, anchor):
    if len(closes) < WARMUP + RANK_DAYS or not all(math.isfinite(x) and x > 0 for x in closes):
        raise ValueError("insufficient or invalid CTA prices")
    moves = changes(closes)
    vols = volatility(moves)
    net = []
    for i in range(WARMUP-1, len(closes)):
        value, scale, signals = position(closes[i+1-WARMUP:i+1], vols[i])
        net.append(value)
    last = net[-1]
    history = closes[WARMUP-1:]
    vol = vols[-1]
    paths, samples = {}, {}
    for h in HORIZONS:
        width = vol * math.sqrt(h / SESSIONS)
        def project(shock):
            return scenario(closes[-WARMUP:], vol, last, h, shock)
        paths[str(h)] = dict(standard=[project(shock) for shock in (width, 0, -width)],
                             custom=[project(i/100) for i in range(-20, 21)])
        samples[str(h)] = evidence(history, net, h, anchor)
    return dict(price=round(closes[-1], 2), change=round(100*moves[-1], 4),
                vol=round(vol*100, 5), scale=round(scale, 5) if vol else None,
                signals=signals, net=round(last, 4), regime=regime(last),
                rank=round(percentile(net[-RANK_DAYS:]), 2), week=round(last-net[-6], 4),
                scenarios=paths, samples=samples, exposure=[round(v, 4) for v in net],
                performance=[round(100*x/history[0], 5) for x in history])


def build(series, now, previous=None):
    """Update the four indices as one observation. Reject gaps rather than filling prices."""
    days = sorted(series["SPX"])
    if len(days) < 2000 or any(sorted(series[k]) != days for k in SYMBOLS):
        raise ValueError("CTA calendars are incomplete or differ")
    if previous and days[-1] < previous["date"]:
        raise ValueError("CTA date regressed")
    if previous and any(day not in series["SPX"] for day in previous["days"] if day >= days[0]):
        raise ValueError("CTA history lost a trading day")
    if (now.date() - date.fromisoformat(days[-1])).days > 6:
        raise ValueError("stale CTA close")
    valid = days[WARMUP-1:]
    # Keep sampling dates fixed as the provider's rolling 10-year window advances.
    anchor_day = (previous or {}).get("anchor", "2024-01-02")
    if anchor_day not in valid:
        anchor_day = valid[len(valid)//2]
    anchor = valid.index(anchor_day)
    return dict(date=days[-1], days=valid, anchor=anchor_day, checked=now.isoformat(timespec="seconds"),
                target=100*TARGET, neutral=NEUTRAL, decay=DECAY, limit=LIMIT, rankDays=RANK_DAYS,
                tickers={k: model([series[k][d] for d in days], anchor) for k in SYMBOLS})
