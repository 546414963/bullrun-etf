"""Refresh issuer repurchases from public disclosures. Amounts are millions of local currency."""
import html
import json
import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from email.utils import parsedate_to_datetime
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

IR = {
    "MU": "https://investors.micron.com",
    "NVDA": "https://investor.nvidia.com",
    "SK": "https://news.skhynix.com",
    "AMD": "https://ir.amd.com",
    "QCOM": "https://investor.qualcomm.com",
}
REPORTS = "/feed/FinancialReport.svc/GetFinancialReportList?LanguageId=1"
SK_CASH = "https://stockanalysis.com/quote/krx/000660/financials/cash-flow-statement/?p=quarterly"
CAP_URLS = {
    k: "https://stockanalysis.com/" + ("quote/krx/000660" if k == "SK" else "stocks/"+k.lower())
       + "/financials/ratios/?p=quarterly" for k in IR
}
AMD_REPORTS = "/financial-information/financial-results"
FEEDS = {k: v + {"SK": "/en/feed/", "AMD": "/news-events/press-releases/rss"}.get(
    k, "/rss/PressRelease.aspx?LanguageId=1") for k, v in IR.items()}
QUARTERS = ("first", "second", "third", "fourth")
LONG_DATE = r"[A-Z][a-z]+ \d{1,2}, 20\d{2}"
OUTFLOW = r"(?:\(\s*[\d,]+\s*\)|[—–-]|0)"
QCOM_Q1 = "https://www.sec.gov/Archives/edgar/data/804328/000080432826000017/qcom-20251228.htm"


def plain(page):
    clean = re.sub(r"<(script|style)\b.*?</\1>", "", page, flags=re.S | re.I)
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", clean)).split())


def link(symbol, path):
    url = urljoin(IR[symbol], path.replace("http://", "https://", 1))
    parts = urlsplit(url)
    allowed = {urlsplit(IR[symbol]).netloc}
    if symbol == "NVDA":
        allowed.add("nvidianews.nvidia.com")
    if symbol == "QCOM" and parts.path.startswith("/CIK-0000804328/"):
        allowed.add("d18rn0p25nwr6d.cloudfront.net")
    if parts.scheme != "https" or parts.netloc not in allowed:
        raise ValueError("unexpected issuer link")
    return url


def reports(symbol, page):
    result = {}
    if symbol == "AMD":
        for path, q, year in re.findall(
                r'href="([^"]+/amd-reports-(first|second|third|fourth)-quarter[^"]*?-(20\d\d)-financial-results)"', page):
            result[f"{year}Q{QUARTERS.index(q)+1}"] = link(symbol, path)
    else:
        for r in json.loads(page)["GetFinancialReportListResult"]:
            name = r["ReportSubType"].lower().split(" ")[0]
            if name not in QUARTERS:
                continue
            key = f'{int(r["ReportYear"])}Q{QUARTERS.index(name)+1}'
            category = "online" if symbol == "QCOM" else "news"
            paths = [d["DocumentPath"] for d in r["Documents"] if d["DocumentCategory"] == category]
            # A missing/unsupported new filing must be visible, never attributed to an older quarter.
            result[key] = paths[0] if paths else ""
    if not result:
        raise ValueError("empty report index")
    return result


def first_amount(text, label, optional=False):
    match = re.search(label + r"\s+(" + OUTFLOW + r")(?=\s|$)", text, re.I)
    if not match:
        if optional:
            return None
        raise ValueError("missing cash flow line " + label)
    return int(re.sub(r"[^\d]", "", match[1]) or "0")


def iso(s):
    return datetime.strptime(s, "%B %d, %Y").date().isoformat()


def dated_balance(text, end):
    """Read only explicit unused authority tied to this quarter's closing date."""
    pattern = (r"(?:as of|at) (" + LONG_DATE + r"),?\s+(?:(?:we|the company) had )?"
               r"(?:approximately )?\$\s*([\d,]+(?:\.\d+)?) (million|billion) "
               r"(?:remain(?:ed|s)? available for future (?:stock|share) repurchases|"
               r"remained authorized for repurchase under our stock repurchase|"
               r"in remaining (?:share|stock) repurchase authorization)")
    amounts = {float(Decimal(n.replace(",", "")) * (1000 if unit.lower() == "billion" else 1))
               for day,n,unit in re.findall(pattern, text, re.I) if iso(day) == end}
    if len(amounts) > 1:
        raise ValueError("conflicting repurchase balances")
    return next(iter(amounts), None)


def amd_balance(index_page, row, get):
    """The earnings release and its linked 10-Q/10-K can arrive on different days."""
    stamp = row["end"].replace("-", "")
    match = re.search(r'href="([^"]+/sec-filings/content/[\d-]+/amd-' + stamp + r'\.htm)"', index_page)
    if not match:
        return
    url = link("AMD", match[1])
    if row.get("balanceUrl") == url:
        return
    amount = dated_balance(plain(get(url)), row["end"])
    if amount is None:
        raise ValueError("AMD filing missing closing balance")
    row.update(balance=amount, balanceUrl=url)


def parse_release(symbol, key, url, page):
    text = plain(page)
    before, _, statement = text.partition("STATEMENTS OF CASH FLOWS")
    header, _, flows = statement.partition("Cash flows from operating activities")
    if not flows or "millions" not in header.lower() or len(header) > 350:
        raise ValueError("unknown cash flow statement")
    q = int(key[-1])
    if symbol == "MU":
        # Micron publishes cumulative fiscal-year cash flows, even in its Q4 release.
        expected = ("three months", "six months", "nine months", "year")[q-1]
        if expected + " ended" not in header.lower():
            raise ValueError("Micron period mismatch")
        end = iso(re.search(LONG_DATE, header)[0])
        # FY25 Q1–Q3 omit this line. Accept zero only if confirmed by the full-year statement.
        buy = first_amount(flows, "Repurchases of common stock . repurchase program",
                           optional=key in ("2025Q1", "2025Q2", "2025Q3"))
        tax = first_amount(flows, "withholdings on employee equity awards", optional=True)
    else:
        if "three months ended" not in header.lower():
            raise ValueError("expected a discrete quarter")
        if symbol == "NVDA":
            end = iso(re.search(r"quarter ended (" + LONG_DATE + ")", before, re.I)[1])
            tax = first_amount(flows, "(?:employee stock plan taxes|tax on restricted stock units)", True)
        else:
            end = iso(re.search(LONG_DATE, header)[0])
            tax = first_amount(flows, "repurchases for tax withholding on employee equity plans", True)
        buy = first_amount(flows, "Repurchases of common stock")
    fiscal_start = {"MU": 9, "NVDA": 2, "AMD": 1}[symbol]
    anchor = date(int(key[:4]) - int(fiscal_start != 1), fiscal_start, 1)
    days = (date.fromisoformat(end) - anchor).days
    if abs(days - 91*q) > 20:
        raise ValueError("fiscal quarter mismatch")
    released = iso(re.search(LONG_DATE, before)[0])
    if not 0 <= (date.fromisoformat(released) - date.fromisoformat(end)).days <= 100:
        raise ValueError("release date mismatch")
    row = dict(end=end, released=released, url=url, buy=buy, tax=tax)
    # Only explicit authorization language is eligible. Never infer new limits from cash flows.
    add = re.search(r"(?:approved an (?:increase of|additional)|authorized a) \$([\d.]+) billion "
                    r"(?:increase in the amount authorized under its stock repurchase program|"
                    r"(?:to|in) (?:the company.s )?share repurchase authorization)", before, re.I)
    balance = re.search(r"\$([\d.]+) billion remaining under its share repurchase authorization", before, re.I)
    if add:
        row["increase"] = int(Decimal(add[1])*1000)
    explicit = dated_balance(before, end)
    if explicit is not None:
        row["balance"] = explicit
    elif balance and symbol == "NVDA":
        # Earnings releases can mention a later balance in the same paragraph.
        start = before.rfind(". ", 0, balance.start()) + 1
        sentence = before[start:balance.end()] + before[balance.end():].split(". ", 1)[0]
        dates = re.findall(r"\b(?:as of|at|on) (" + LONG_DATE + r")", sentence, re.I)
        if all(iso(day) == end for day in dates):
            row["balance"] = int(Decimal(balance[1])*1000)
    return row


def qualcomm(key, url, page):
    text = plain(page)
    matches = re.search(r"CASH FLOWS - USD \(\$\) \$ in Millions (\d+) Months Ended "
                        r"([A-Za-z]+\.? \d+, 20\d\d) ([A-Za-z]+\.? \d+, 20\d\d)", text)
    if not matches or int(matches[1]) != int(key[-1])*3:
        raise ValueError("Qualcomm YTD columns")
    flows = text[matches.end():]
    def pair(label):
        match = re.search(label + f" ({OUTFLOW}) ({OUTFLOW})", flows)
        return [int(re.sub(r"[^\d]", "", x) or "0") for x in match.groups()]
    buy = pair("Repurchases and retirements of common stock")
    tax = pair("Payments of tax withholdings related to vesting of share-based awards")
    result = {}
    for i in range(2):
        period = str(int(key[:4])-i) + key[-2:]
        month, rest = matches[i+2].split(" ", 1)
        end = datetime.strptime(f"{month[:3]} {rest}", "%b %d, %Y").date()
        # A 52/53-week fiscal year can put the first quarter's end in January.
        anchor = date(int(period[:4])-1, 10, 1)
        if abs((end - anchor).days - 91*int(period[-1])) > 20:
            raise ValueError("Qualcomm fiscal quarter mismatch")
        result[period] = dict(end=end.isoformat(), url=url, buy=buy[i], tax=tax[i])
    balance = dated_balance(text, result[key]["end"])
    if balance is not None:
        result[key]["balance"] = balance
    return result


def korean_cash(page):
    text = plain(page)
    if "millions KRW" not in text:
        raise ValueError("expected millions KRW")
    keys = re.findall(r"Q([1-4]) (20\d\d)", text.split("Fiscal Quarter ", 1)[1].split("Period Ending", 1)[0])
    dates = re.findall(r"[A-Z][a-z]{2} \d{1,2}, 20\d\d", text.split("Period Ending ", 1)[1].split("Operating Cash Flow")[0])
    values = text.split("Repurchase of Common Stock ", 1)[1].split()[:len(keys)]
    result = {}
    for (q, year), raw, value in zip(keys, dates, values, strict=True):
        end = datetime.strptime(raw, "%b %d, %Y").date()
        if end.month != 3*int(q) or end.year != int(year) or not re.fullmatch(r"-[\d,]+|-|0", value):
            raise ValueError("unexpected SK cash flow column")
        buy = None if value == "-" else -int(value.replace(",", ""))
        result[year+"Q"+q] = dict(end=end.isoformat(), url=SK_CASH, buy=buy, tax=None)
    if not result or not any(v["buy"] is not None for v in result.values()):
        raise ValueError("empty SK history")
    return result


def capitalization(symbol, page, now, previous=None):
    """Read current and quarter-end equity market values, in millions like the buybacks."""
    previous = previous or {}
    uid, currency, zone = (("KRX-000660", "KRW", "Asia/Seoul") if symbol == "SK"
                           else (symbol, "USD", "America/New_York"))
    quote = re.search(r'\bquote:\{([^{}]+)\}', page)
    profile = re.search(r'curr:\{main:"(\w+)",price:"(\w+)",[^}]*\},marketCap:(\d+(?:\.\d+)?),', page)
    if (not quote or f'uid:"{uid}"' not in quote[1] or not profile
            or profile[1] != currency or profile[2] != currency):
        raise ValueError("wrong market cap symbol or currency")
    timestamp = re.search(r'\bts:(\d{13})(?:\.\d+)?(?:,|$)', quote[1])
    trading_day = re.search(r'\btd:"(\d{4}-\d\d-\d\d)"', quote[1])
    if not timestamp or not trading_day:
        raise ValueError("undated market cap")
    at = datetime.fromtimestamp(int(timestamp[1])/1000, timezone.utc).replace(microsecond=0)
    if (at.astimezone(ZoneInfo(zone)).date().isoformat() != trading_day[1]
            or not -timedelta(minutes=15) <= now-at <= timedelta(days=10)
            or (previous and at < datetime.fromisoformat(previous["asOf"]))):
        raise ValueError("invalid or regressed market cap date")

    # The first cell is the current snapshot. Never assign it to the last fiscal quarter.
    block = re.search(r'financialData:\{datekey:(\[[^\]]+\])[^{}]*?\bmarketcap:(\[[^\]]+\])', page)
    if not block or 'statement:"ratios",period:"quarterly"' not in page:
        raise ValueError("missing quarterly market caps")
    dates, caps = map(json.loads, block.groups())
    def valid(value):
        return type(value) in (int,float) and math.isfinite(value) and value > 0
    if (not dates or dates[0] != "TTM" or len(dates) != len(caps) or len(set(dates)) != len(dates)
            or not valid(caps[0]) or not math.isclose(caps[0], float(profile[3]), rel_tol=1e-10)):
        raise ValueError("inconsistent market cap columns")
    history = dict(previous.get("quarters", {}))
    for day, value in zip(dates[1:], caps[1:], strict=True):
        if date.fromisoformat(day).isoformat() > trading_day[1]:
            raise ValueError("future market cap quarter")
        if value is not None:
            if not valid(value):
                raise ValueError("invalid quarter-end market cap")
            history[day] = round(value) / 1_000_000
    return dict(value=round(caps[0])/1_000_000, currency=currency, asOf=at.isoformat(),
                date=trading_day[1], quarters=history, url=CAP_URLS[symbol])


def adjacent(key, offset=-1):
    n = int(key[:4])*4 + int(key[-1])-1 + offset
    return f"{n//4}Q{n%4+1}"


def quarters(symbol, raw):
    result = {}
    for key, entry in sorted(raw.items()):
        row = entry.copy()
        if symbol in ("MU", "QCOM") and not key.endswith("Q1"):
            row["ytd"] = {"buy": row["buy"], "tax": row["tax"]}
            prev = raw.get(adjacent(key))
            for name in ("buy", "tax"):
                a, b = row[name], prev and prev[name]
                row[name] = a-b if a is not None and b is not None else None
                if row[name] is not None and row[name] < 0:
                    raise ValueError("decreasing YTD amount")
        result[key] = row
    return result


def announcements(symbol, page, old):
    items = ElementTree.fromstring(page).findall("./channel/item")
    if not items:
        raise ValueError("empty issuer feed")
    signals = {item["url"]: item for item in old}
    for item in items:
        title = " ".join(item.findtext("title", "").split())
        # SK frequently includes new repurchase decisions inside its results announcements.
        headline = re.search(r"buy[ -]?backs?|repurchas|treasury (?:stock|shares)|shareholder returns?|"
                             r"share cancellation|stock retirement", title, re.I)
        if not headline and not (symbol == "SK" and "financial results" in title.lower()
                                 and re.search("repurchas|buyback", " ".join(item.itertext()), re.I)):
            continue
        url = link(symbol, item.findtext("link"))
        day = parsedate_to_datetime(item.findtext("pubDate")).date().isoformat()
        item = dict(date=day, title=title[:180], url=url)
        # Parse only explicit USD authorizations, never a combined dividend or return target.
        amount = re.search(r"\bnew \$([0-9]+(?:\.[0-9]+)?) (billion|million) "
                           r"(?:stock|share) repurchase authorization\b", title, re.I)
        if symbol != "SK" and amount:
            item["increase"] = float(Decimal(amount[1]) * (1000 if amount[2].lower() == "billion" else 1))
        signals[url] = item
    return sorted(signals.values(), key=lambda x: x["date"], reverse=True)[:20]


def refresh_cash(symbol, old, get, index_page=None):
    raw = {}
    for key, saved in old.items():
        row = saved.copy()
        row.update(row.pop("ytd", {}))
        raw[key] = row
    if symbol == "SK":
        incoming = korean_cash(get(SK_CASH))
        for key, row in incoming.items():
            if key not in raw or row["buy"] is not None:
                raw[key] = row
    else:
        if index_page is None:
            index_page = get(IR[symbol] + (AMD_REPORTS if symbol == "AMD" else REPORTS))
        index = reports(symbol, index_page)
        if symbol == "QCOM":
            # The Q1 investor index links to the SEC viewer instead of an HTML report.
            raw.setdefault("2026Q1", dict(end="2025-12-28", buy=2650, tax=280, url=QCOM_Q1))
            raw.setdefault("2025Q1", dict(end="2024-12-29", buy=1750, tax=315, url=QCOM_Q1))
        for key in sorted(index, reverse=True)[:{"QCOM": 3, "MU": 13}.get(symbol, 12)]:
            if symbol == "QCOM" and key <= "2026Q1":
                continue
            url = link(symbol, index[key])
            if not index[key] or url.endswith(".pdf"):
                raise ValueError("missing HTML report for " + key)
            if raw.get(key, {}).get("url") == url:
                continue
            if symbol == "QCOM":
                for period, row in qualcomm(key, url, get(url)).items():
                    if period == key or period not in raw:
                        raw[period] = row
            else:
                raw[key] = parse_release(symbol, key, url, get(url))
        if symbol == "MU" and raw.get("2025Q4", {}).get("buy") == 0:
            for key in ("2025Q1", "2025Q2", "2025Q3"):
                if key in raw and raw[key]["buy"] is None:
                    raw[key]["buy"] = 0
        incoming = index
    if not raw or (old and max(incoming) < max(old)):
        raise ValueError("quarter regressed")
    return raw


def refresh(old, now, get):
    """Check report indexes daily. Keep each issuer and its RSS feed independently recoverable."""
    def update(symbol):
        previous = old.get(symbol, {})
        item = dict(previous, failed=[])
        try:
            index = get(IR[symbol] + AMD_REPORTS) if symbol == "AMD" else None
            raw = refresh_cash(symbol, previous.get("rows", {}), get, index)
            rows = quarters(symbol, raw)
            last = rows[max(rows)]
            if last["end"] > now.date().isoformat():
                raise ValueError("future quarter")
            if symbol != "SK" and last["buy"] is None:
                raise ValueError("missing previous cumulative report")
            if symbol == "AMD":
                try:
                    amd_balance(index, last, get)
                except Exception as exc:
                    print("buybacks balance", symbol, type(exc).__name__)
                    item["failed"].append("余额")
            item.update(rows=rows, checked=now.isoformat(timespec="seconds"))
        except Exception as exc:
            print("buybacks", symbol, type(exc).__name__, str(exc)[:90])
            item["failed"].append("财报")
        try:
            item["news"] = announcements(symbol, get(FEEDS[symbol]), previous.get("news", []))
            item["newsChecked"] = now.isoformat(timespec="seconds")
        except Exception as exc:
            print("buybacks feed", symbol, type(exc).__name__)
            item["failed"].append("公告")
        try:
            item["cap"] = capitalization(symbol, get(CAP_URLS[symbol]), now, previous.get("cap"))
        except Exception as exc:
            print("buybacks market cap", symbol, type(exc).__name__)
            item["failed"].append("市值")
        return symbol, item
    with ThreadPoolExecutor(max_workers=3) as pool:
        return dict(pool.map(update, IR))
