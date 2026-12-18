"""Independent context for the CTA simulation. Never feed reported holdings into past signals."""
import json
import math
import re
import statistics
from datetime import date, datetime, timedelta
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

import cta_model

CONTRACTS = {"SPX": ("ES", "13874A"), "NDX": ("NQ", "209742"), "RUT": ("RTY", "239742")}
AUM = "https://ionanalytics.com/barclayhedge/solutions/assets-under-management/cta-industry-assets-under-management/"
SG = ("https://portal.barclayhedge.com/cgi-bin/indices/displayHfIndex.cgi?"
      "indexCat=SG-Prime-Services-Indices&indexName=SG-Trend-Index")
TFF = "https://publicreporting.cftc.gov/resource/gpe5-46if.json?"
FUTURES = "https://query1.finance.yahoo.com/v8/finance/chart/{}%3DF?range=1mo&interval=1d"


def industry(text):
    if "USD Billions" not in text:
        raise ValueError("unknown AUM units")
    quarters = re.findall(r"([1-4])(?:st|nd|rd|th) Qtr (20\d\d)", text)
    if len(quarters) < 3:
        raise ValueError("AUM dates missing")
    def values(name):
        found = re.search(name + r"((?:\s*\$[\d,.]+){3})", text)
        if not found:
            raise ValueError("missing AUM row")
        return [float(x.replace(",", "")) for x in found[1].split("$")[1:]]
    total, systematic = values("Managed Futures"), values("Systematic Traders")
    records = {f"{year}Q{q}": [total[i],systematic[i]] for i,(q,year) in enumerate(quarters[:3])}
    if len(records) != 3 or not all(0 < s <= a < 100000 for a,s in records.values()):
        raise ValueError("invalid quarter statistics")
    return records


def benchmark(text):
    match = re.search(r"MTD YTD SG Trend Index ([+-]?[\d.]+)% ([+-]?[\d.]+)%\s*\*?\s*"
                      r"Estimated performance as of ([A-Za-z]+-\d{1,2}-\d{4})", text)
    if not match:
        raise ValueError("SG Trend estimated return missing")
    months = "January February March April May June July August September October November December".split()
    m,d,y = match[3].split("-")
    when = date(int(y),months.index(m)+1,int(d)).isoformat()
    values = [float(match[1]),float(match[2])]
    if not all(-100 <= v < 1000 for v in values):
        raise ValueError("SG Trend invalid return")
    return {when: values}


def reports_url(previous):
    history = previous.get("tff", {})
    since = date(2016,12,19)
    if all(history.get(k) for k in CONTRACTS):
        since = date.fromisoformat(min(max(history[k]) for k in CONTRACTS)) - timedelta(days=45)
    ids = ",".join("'"+code+"'" for _,code in CONTRACTS.values())
    return TFF + urlencode({
        "$select": "report_date_as_yyyy_mm_dd,cftc_contract_market_code,open_interest_all,"
                   "lev_money_positions_long,lev_money_positions_short",
        "$where": f"cftc_contract_market_code in ({ids}) and report_date_as_yyyy_mm_dd >= '{since}T00:00:00'",
        "$order": "report_date_as_yyyy_mm_dd DESC", "$limit": 5000})


def reports(text, previous, today):
    old = previous.get("tff", {})
    by_id = {code:k for k,(_,code) in CONTRACTS.items()}
    incoming = {k:{} for k in CONTRACTS}
    for r in json.loads(text):
        key = by_id[r["cftc_contract_market_code"]]
        day = date.fromisoformat(r["report_date_as_yyyy_mm_dd"][:10])
        row = [int(r[f]) for f in ("lev_money_positions_long","lev_money_positions_short","open_interest_all")]
        if day > today or min(row)<0 or row[2]<=0 or max(row[:2])>row[2] or day.isoformat() in incoming[key]:
            raise ValueError("invalid TFF row")
        incoming[key][day.isoformat()] = row
    dates = {max(rows) for rows in incoming.values()}
    if len(dates)!=1 or (today-date.fromisoformat(max(dates))).days > 14:
        raise ValueError("incomplete or stale TFF batch")
    merged = {}
    for k,rows in incoming.items():
        if max(rows) < max(old.get(k,{}), default=""):
            raise ValueError("TFF date regressed")
        merged[k] = {**old.get(k,{}), **rows}
        if len(merged[k]) < 260:
            raise ValueError("insufficient TFF history")
    return merged


def future(text, symbol, day):
    data = json.loads(text)["chart"]["result"][0]
    if data["meta"]["symbol"] != symbol+"=F" or data["meta"]["instrumentType"] != "FUTURE":
        raise ValueError("incorrect futures contract")
    zone = ZoneInfo(data["meta"]["exchangeTimezoneName"])
    q = data["indicators"]["quote"][0]
    # Providers can repeat the preceding session's volume on a new closing bar.
    # Label the last distinct observation separately rather than re-dating it.
    volume_day, last_volume = None, None
    for stamp,price,volume in zip(data["timestamp"],q["close"],q["volume"],strict=True):
        current = datetime.fromtimestamp(stamp,zone).date().isoformat()
        if current > day:
            break
        if volume and volume > 0 and volume != last_volume:
            volume_day, last_volume = current, int(volume)
        if current == day:
            if price is None or not math.isfinite(price) or price<=0:
                raise ValueError("invalid futures price")
            return dict(date=day, symbol=symbol, price=round(price,2),
                        volume=last_volume, volumeDate=volume_day)
    raise ValueError("futures close missing for index date")


def compare(rows, days, exposure):
    """Ex-post comparison at report dates. No interpolation or trading on unpublished data."""
    by_day = dict(zip(days,exposure,strict=True))
    matched = sorted(rows.keys() & by_day.keys())
    def ratio(day):
        long,short,oi = rows[day]
        return 100*(long-short)/oi
    ranks = sorted(rows)[-156:]
    rank = cta_model.percentile([ratio(t) for t in ranks])
    dx,dy = [],[]
    for a,b in zip(matched,matched[1:]):
        if (date.fromisoformat(b)-date.fromisoformat(a)).days > 10:
            continue
        dx.append(by_day[b]-by_day[a])
        dy.append(ratio(b)-ratio(a))
    corr = None
    if len(dx)>=30 and len(set(dx))>1 and len(set(dy))>1:
        corr = round(statistics.correlation(dx,dy),3)
    return dict(n=len(dx), correlation=corr, through=matched[-1] if matched else None,
                rank=round(rank,1) if rank is not None else None, periods=len(ranks))


def refresh(model, previous, now, get, clean):
    """Keep separate dates and last successful observations if any single source fails."""
    feeds = dict(previous)
    failed = []
    today = now.astimezone(ZoneInfo("America/New_York")).date()
    def update(key, fn):
        try:
            feeds[key] = fn()
        except Exception as exc:
            print("CTA", key, type(exc).__name__)
            failed.append(key)

    def institution(key, url, parse):
        rows = parse(clean(get(url)))
        old = previous.get(key,{})
        if old and max(rows) < max(old):
            raise ValueError("institution date regressed")
        if key == "sg" and not 0 <= (today-date.fromisoformat(max(rows))).days <= 10:
            raise ValueError("stale SG benchmark")
        return {**old,**rows}

    update("tff",lambda: reports(get(reports_url(previous)),previous,today))
    for key,(symbol,_) in CONTRACTS.items():
        update(key, lambda: future(get(FUTURES.format(symbol)),symbol,model["date"]))
    update("sg",lambda: institution("sg", SG, benchmark))
    # The normal job runs Tue–Sat. Check the quarterly source once per week
    # on the first available run, even after a holiday or a schedule change.
    week = (today-timedelta(days=today.weekday())).isoformat()
    if not previous.get("aum") or previous.get("aumChecked","") < week:
        update("aum",lambda: institution("aum", AUM, industry))
        if "aum" not in failed:
            feeds["aumChecked"] = today.isoformat()
    feeds["failed"] = failed
    for key,rows in feeds.get("tff",{}).items():
        r = model["tickers"][key]
        r["comparison"] = compare(rows,model["days"],r["exposure"])
    return feeds
