"""Fetch CNN's Fear & Greed page data and merge it into the site's static archive."""
from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from cnn_history import prepare_history
from trading_calendar import download, refresh_nyse

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "web" / "data_fear_greed.js"
URL = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata"
HISTORY_START = "2021-02-01"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Origin": "https://edition.cnn.com",
    "Referer": "https://edition.cnn.com/markets/fear-and-greed",
}
INDICATORS = {
    "market_momentum_sp500": "标普500动能",
    "market_momentum_sp125": "标普500与125日均线",
    "stock_price_strength": "股价强度",
    "stock_price_breadth": "市场宽度",
    "put_call_options": "看跌/看涨期权",
    "market_volatility_vix": "市场波动率（VIX）",
    "market_volatility_vix_50": "VIX 50日均线",
    "junk_bond_demand": "高收益债需求",
    "safe_haven_demand": "避险需求",
}


def read_existing():
    if not OUT.exists():
        return {"history": [], "indicators": {}, "updated": None}
    raw = OUT.read_text(encoding="utf-8-sig")
    match = re.match(r"\s*window\.CNN_FNG_DATA\s*=\s*", raw)
    if not match:
        raise ValueError(f"Unexpected data file format: {OUT}")
    payload = raw[match.end():].strip()
    if payload.endswith(";"):
        payload = payload[:-1].rstrip()
    return json.loads(payload)


def score_points(block):
    out = {}
    for point in (block or {}).get("data", []):
        try:
            stamp = datetime.fromtimestamp(float(point["x"]) / 1000, timezone.utc)
            day = stamp.date().isoformat()
            value = float(point["y"])
            if 0 <= value <= 100:
                out[day] = {"date": day, "value": round(value, 2), "rating": str(point.get("rating", "neutral"))}
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
    return out


def raw_points(block):
    """Keep raw daily measurements; component history is not a 0..100 score series."""
    out = {}
    for point in (block or {}).get("data", []):
        try:
            stamp = datetime.fromtimestamp(float(point["x"]) / 1000, timezone.utc)
            day = stamp.date().isoformat()
            value = float(point["y"])
            if -1_000_000 < value < 1_000_000:
                out[day] = {"date": day, "value": round(value, 4)}
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
    return out


def main():
    backfill = "--backfill" in sys.argv[1:]
    request_url = f"{URL}/{HISTORY_START}" if backfill else URL
    response = requests.get(request_url, headers=HEADERS, timeout=60)
    response.raise_for_status()
    payload = response.json()
    headline = payload.get("fear_and_greed") or {}
    score = float(headline["score"])
    if not 0 <= score <= 100:
        raise ValueError("CNN headline score outside 0..100")

    archive = read_existing()
    history = {
        row["date"]: row for row in archive.get("history", [])
        if row.get("date") and row["date"] >= HISTORY_START
    }
    headline_points = score_points(payload.get("fear_and_greed_historical"))
    headline_points = {day: row for day, row in headline_points.items() if day >= HISTORY_START}
    if backfill:
        earliest = min(headline_points) if headline_points else None
        if earliest is None or earliest > HISTORY_START:
            raise RuntimeError(
                f"CNN returned headline history only from {earliest or 'no dates'}; "
                f"expected the requested long history from {HISTORY_START}."
            )
    history.update(headline_points)
    stamp = headline.get("timestamp")
    as_of = datetime.fromisoformat(stamp.replace("Z", "+00:00")).date().isoformat() if stamp else datetime.now(timezone.utc).date().isoformat()
    history[as_of] = {"date": as_of, "value": round(score, 2), "rating": str(headline.get("rating", "neutral"))}

    indicators = archive.get("indicators", {})
    for key, label in INDICATORS.items():
        block = payload.get(key) or {}
        previous = indicators.get(key, {})
        # Older collector versions stored raw y values under `history`, and
        # sometimes replaced the latest raw point with today's normalized score.
        # Keep those historical raw values, then let CNN's raw `data` win.
        old = {
            row["date"]: {k: row[k] for k in ("date", "value", "source") if k in row}
            for row in previous.get("series", []) + previous.get("history", [])
            if row.get("date") and row["date"] >= HISTORY_START and isinstance(row.get("value"), (int, float))
        }
        old.update({day: row for day, row in raw_points(block).items() if day >= HISTORY_START})
        latest = block.get("score")
        saved = {
            "label": label,
            "score": round(float(latest), 2) if latest is not None else None,
            "rating": str(block.get("rating", "")),
            "series": [old[d] for d in sorted(old)],
        }
        indicators[key] = saved

    archive.update({
        "source": "CNN Fear & Greed Index",
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "asOf": as_of,
        "headline": {
            "score": round(score, 2), "rating": str(headline.get("rating", "neutral")),
            "timestamp": stamp, "previous_close": headline.get("previous_close"),
            "previous_1_week": headline.get("previous_1_week"),
            "previous_1_month": headline.get("previous_1_month"),
            "previous_1_year": headline.get("previous_1_year"),
        },
        "history": [history[d] for d in sorted(history)],
        "indicators": indicators,
    })
    today = datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    archive["nyseCalendar"] = refresh_nyse(archive.get("nyseCalendar"), today)
    prepare_history(archive, get=download)
    write_archive(archive)
    print(f"CNN Fear & Greed saved: {len(archive['history'])} days, as of {as_of}")


def write_archive(archive):
    OUT.write_text("window.CNN_FNG_DATA = " + json.dumps(archive, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + ";\n", encoding="utf-8")


if __name__ == "__main__":
    main()
