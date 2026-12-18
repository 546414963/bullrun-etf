"""End-of-day equity index trend simulation. No holdings or dollar flow inference."""
from copy import copy
import math
import statistics
from datetime import date

SYMBOLS = {"SPX": "^GSPC", "NDX": "^NDX", "RUT": "^RUT", "SOX": "^SOX"}
# Two EMA pairs per speed. Equal weight across speeds and stop rules.
PAIRS = (((5, 20), (10, 50)), ((20, 80), (30, 120)), ((40, 160), (50, 200)))
STOPS = (1., 1.5, 2., None)  # in units of five-day volatility, plus buy-and-hold trend
TARGET = .15
DECAY = .94
SESSIONS = 252
HORIZONS = (5, 21)
MA_DAYS = (50, 120, 200)
LOSS_LEVELS = (3, 5, 10)
WARMUP = max(b for pairs in PAIRS for a, b in pairs)
RANK_DAYS = 260
NEUTRAL = 10
PATHS = 40


def changes(x):
    return [b / a - 1 for a, b in zip(x, x[1:])]


def volatility(returns):
    """Annualised EWMA of squared daily simple returns."""
    variance = 0.
    result = [0.]
    for r in returns:
        variance = DECAY * variance + (1 - DECAY) * r * r
        result.append(math.sqrt(variance * SESSIONS))
    return result


def percentile(values):
    """Inclusive percentile. Equal observations share their average rank."""
    if len(values) < 2:
        return None
    current = values[-1]
    below = sum(v < current for v in values)
    return 100 * (below + (values.count(current)-1)/2) / (len(values)-1)


def regime(net):
    return "long" if net >= NEUTRAL else "short" if net <= -NEUTRAL else "flat"


def spread_width(fast, slow):
    # SD of the EMA gap for a random walk with unit step variance.
    # Sum of squared return loadings (q_slow**j - q_fast**j), j >= 1.
    a, b = (fast-1)/(fast+1), (slow-1)/(slow+1)
    return math.sqrt(a*a/(1-a*a) + b*b/(1-b*b) - 2*a*b/(1-a*b))


SPECS = [(a, b, spread_width(a, b)) for pairs in PAIRS for a, b in pairs]
ALPHA = {n: 2/(1+n) for a, b, _ in SPECS for n in (a, b)}


def advance(side, stop, direction, price, width, factor, breakout):
    """Apply yesterday's stop before ratcheting. A stopped sleeve waits for a breakout."""
    if not direction or factor is None:
        return direction, None
    if side == direction:
        if (price-stop)*side <= 0:
            return 0, None
    elif side == 0 and not breakout:
        return 0, None
    else:
        stop = None
    limit = price * math.exp(-direction*factor*width)
    if stop is not None:
        limit = max(limit, stop) if direction > 0 else min(limit, stop)
    return direction, limit


class Trend:
    """Immutable-by-replacement state, so paths can branch from one close."""
    def __init__(self, price):
        self.ema = dict.fromkeys(ALPHA, price)
        self.trail = [price]
        self.var = 0.
        self.sleeves = [(0, None)] * 12

    def step(self, price):
        r = price/self.trail[-1]-1
        self.var = DECAY*self.var + (1-DECAY)*r*r
        vol = math.sqrt(self.var)
        self.ema = {n: old+ALPHA[n]*(price-old) for n,old in self.ema.items()}
        values = [math.tanh((self.ema[a]/self.ema[b]-1)/(vol*w)) if vol else 0.
                  for a,b,w in SPECS]
        self.signals = [(values[i]+values[i+1])/2 for i in (0,2,4)]
        self.scale = min(1., TARGET/(vol*math.sqrt(SESSIONS))) if vol else 0.
        exposure = 0.
        updated = []
        for strength in self.signals:
            direction = (strength > 0) - (strength < 0)
            breakout = price > max(self.trail) if direction > 0 else price < min(self.trail)
            for factor in STOPS:
                old = self.sleeves[len(updated)]
                state = advance(*old, direction, price, vol*math.sqrt(5), factor, breakout)
                updated.append(state)
                exposure += state[0]*abs(strength)
        self.trail = (self.trail+[price])[-10:]
        self.sleeves = updated
        self.net = self.scale * 100 * exposure/len(updated)
        return self.net

    def describe(self):
        rows = []
        for i, score in enumerate(self.signals):
            group = self.sleeves[i*4:i*4+4]
            rows.append(dict(pairs=PAIRS[i], weight=1/3, signal=round(100*score,4),
                             active=sum(side != 0 for side,_ in group),
                             contribution=round(100*self.scale*abs(score)*sum(s for s,_ in group)/12,4)))
        return rows

    def levels(self):
        # Potential exits, not forecasts. A direction reversal may close a sleeve earlier.
        out = {"sell": [], "cover": []}
        for i,(side,stop) in enumerate(self.sleeves):
            if stop is not None:
                out["sell" if side==1 else "cover"].append(
                    dict(price=round(stop,2), speed=i//4, factor=STOPS[i%4]))
        return out


def paths(closes, vols, h):
    """Nearest historical volatility regimes, using completed disjoint windows only.
    Remove each path's drift so each alternative has exactly the requested endpoint.
    """
    ends = range(len(closes)-1-h, WARMUP-2, -h)
    starts = sorted(ends, key=lambda i: abs(vols[i]-vols[-1]))[:PATHS]
    shapes = []
    for start in starts:
        ratio = vols[-1]/vols[start] if vols[start] else 0.
        logmove = math.log(closes[start+h]/closes[start])
        shapes.append([math.exp(ratio*(math.log(closes[start+j]/closes[start])-j*logmove/h))
                       for j in range(1,h)] + [1.])
    return shapes


def scenario(state, shapes, horizon, shock):
    """Recompute risk, crossovers and stops on every day of every price path."""
    if shock <= -1:
        raise ValueError("nonpositive scenario")
    start = state.trail[-1]
    line = [start*(1+shock)**(i/horizon) for i in range(1,horizon+1)]
    outcomes = []
    for shape in shapes:
        trial = copy(state)
        for price, multiplier in zip(line, shape, strict=True):
            trial.step(price*multiplier)
        outcomes.append(trial.net-state.net)
    low, mid, high = statistics.quantiles(outcomes, n=4, method="inclusive")
    return dict(move=round(100*shock,4), price=round(line[-1],2), delta=round(mid,4),
                exposure=round(state.net+mid,4), low=round(low,4), high=round(high,4))


def evidence(closes, nets, h, anchor):
    """Each offset partitions time into non-overlapping windows. Never pool offsets."""
    def stats(values):
        return dict(n=len(values),
                    win=round(100*sum(x>0 for x in values)/len(values),2) if values else None,
                    median=round(statistics.median(values),4) if values else None)
    differences = {key: [] for key in ("long","flat","short","all")}
    for shift in range(h):
        groups = {k: [] for k in differences}
        for i in range(shift,len(nets)-h,h):
            move = (closes[i+h]/closes[i]-1)*100
            groups[regime(nets[i])].append(move)
            groups["all"].append(move)
        row = {k:stats(v) for k,v in groups.items()}
        if shift == anchor % h:
            base = row
        for key,item in row.items():
            if item["n"]:
                differences[key].append(item["win"]-row["all"]["win"])
    for key, values in differences.items():
        base[key]["offsets"] = len(values)
        base[key]["spread"] = [round(min(values),2),round(max(values),2)] if values else None
    # Count each threshold at most once per completed interval. Include the
    # final close, even if an earlier low has already recovered by that day.
    for item in base.values():
        item["hits"] = {str(p): 0 for p in LOSS_LEVELS}
    for i in range(anchor % h, len(nets)-h, h):
        low = min(closes[i+1:i+h+1])
        for p in LOSS_LEVELS:
            limit = closes[i] * (100-p) / 100
            if low <= limit or math.isclose(low, limit, rel_tol=1e-12):
                for name in ("all", regime(nets[i])):
                    base[name]["hits"][str(p)] += 1
    return base


def simulate(closes):
    if len(closes) < WARMUP + RANK_DAYS or not all(math.isfinite(x) and x>0 for x in closes):
        raise ValueError("insufficient or invalid CTA prices")
    state = Trend(closes[0])
    net, trend = [], []
    for i, price in enumerate(closes[1:], start=1):
        state.step(price)
        if i >= WARMUP-1:
            net.append(state.net)
            # Same three speeds, before stops and position sizing.
            trend.append(100 * statistics.fmean(state.signals))
    return state, net, trend


def model(closes, anchor):
    state, net, trend = simulate(closes)
    moves = changes(closes)
    vols = volatility(moves)
    history = closes[WARMUP-1:]
    averages = []
    for days in MA_DAYS:
        value = statistics.fmean(closes[-days:])
        averages.append(dict(days=days, value=round(value,2),
                             gap=round(100*(closes[-1]/value-1),4)))
    scenarios, samples, trend_samples = {}, {}, {}
    for h in HORIZONS:
        shapes = paths(closes, vols, h)
        width = vols[-1] * math.sqrt(h / SESSIONS)
        def project(shock):
            return scenario(state, shapes, h, shock)
        scenarios[str(h)] = dict(n=len(shapes), standard=[project(x) for x in (width,0,-width)],
                                 custom=[project(i/100) for i in range(-20,21)])
        samples[str(h)] = evidence(history,net,h,anchor)
        trend_samples[str(h)] = evidence(history,trend,h,anchor)
    return dict(price=round(closes[-1],2), change=round(100*moves[-1],4),
                trend=[round(v,4) for v in trend], direction=regime(trend[-1]),
                averages=averages, trendSamples=trend_samples,
                vol=round(vols[-1]*100,5), scale=round(state.scale,5) if vols[-1] else None,
                signals=state.describe(), stops=state.levels(), net=round(net[-1],4),
                regime=regime(net[-1]), rank=round(percentile(net[-RANK_DAYS:]),2),
                week=round(net[-1]-net[-6],4), scenarios=scenarios, samples=samples,
                exposure=[round(v,4) for v in net],
                performance=[round(100*x/history[0],5) for x in history])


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
                target=100*TARGET, neutral=NEUTRAL, decay=DECAY, version=3, rankDays=RANK_DAYS,
                tickers={k: model([series[k][d] for d in days], anchor) for k in SYMBOLS})
