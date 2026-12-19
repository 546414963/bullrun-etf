"""GitHub Actions: restore published inputs and retry only overdue collections."""
import json
import os
import random
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cnn_history import prepare_history
from etf_official import prepare_official
from etf_broad import validate as validate_broad
from etf_pulse import validate as validate_pulse
from futures_archive import validate as validate_futures

BJT = timezone(timedelta(hours=8))
BROAD = "data_etf_broad"
PULSE = "data_etf_pulse"
FUTURES = "data_etf_futures"
EXTRA = {BROAD: validate_broad, PULSE: validate_pulse, FUTURES: validate_futures}
FILES = {
    "data_etf_official": "ETF_OFFICIAL_CONFIG",
    "data_etf_nasdaq": "ETF_NASDAQ_CONFIG",
    BROAD: "ETF_BROAD",
    PULSE: "ETF_PULSE",
    FUTURES: "FUTURES_ARCHIVE",
    "data_fear_greed": "CNN_FNG_DATA",
    "data_semis": "SEMIS",
}
CNN = "data_fear_greed"
SEMIS = "data_semis"
SCHEDULE = Path(__file__).with_name("workflows") / "schedule.yml"


def season(now):
    return "summer" if now.astimezone(ZoneInfo("America/New_York")).dst() else "winter"


def plan(path=SCHEDULE, active=None):
    """Read the tagged cron entries GitHub itself uses, without installing YAML packages."""
    text = path.read_text(encoding="utf-8")
    entries = {}
    primary = {}
    pattern = (r'^\s*-\s+cron:\s*["\x27](\d+ \d+ \* \* ([1-7]-[1-7]))["\x27]'
               r'[ \t]*#\s*(etf|cnn|semis)-(main|retry|summer|winter)\s*\n\s*timezone:\s*Asia/Shanghai\s*$')
    rows = re.findall(pattern, text, re.M)
    if len(rows) != len(re.findall(r"^\s*-\s+cron:", text, re.M)):
        raise ValueError("Check cron syntax, task labels and Asia/Shanghai timezone")
    for cron, days, source, kind in rows:
        minute, hour = map(int, cron.split()[:2])
        first, last = map(int, days.split("-"))
        if minute > 59 or hour > 23 or first > last:
            raise ValueError(cron)
        entries.setdefault(cron, set())
        if kind in ("summer", "winter") and active and active != kind:
            continue
        entries[cron].add(source)
        if kind != "retry":
            slots = primary.setdefault(source, [])
            slot = (hour, minute, range(first, last+1))
            if slot in slots or (slots and source != "cnn"):
                raise ValueError(f"Duplicate {source}-main")
            slots.append(slot)
    if set(primary) != {"etf", "cnn", "semis"}:
        raise ValueError("Each collector needs a primary schedule")
    return primary, entries


def route():
    sources = plan(active=season(datetime.now(BJT)))[1][os.environ["TRIGGER"]]
    window = int(os.environ["CNN_WINDOW_MINUTES"])
    if not 0 <= window <= 15:
        raise ValueError("CNN window must fit the collection timeout (0-15 minutes)")
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        for source in ("cnn", "etf", "semis"):
            print(f"{source}={str(source in sources).lower()}", file=out)
        print(f"window={window}", file=out)


def due(now, source, path=SCHEDULE):
    # GitHub 可能延迟到次日。按北京时间寻找已到期的最近一次工作日任务。
    targets = []
    for hour, minute, weekdays in plan(path, season(now))[0][source]:
        target = now.astimezone(BJT).replace(hour=hour, minute=minute, second=0, microsecond=0)
        while target > now or target.isoweekday() not in weekdays:
            target -= timedelta(days=1)
        targets.append(target)
    # 延迟触发时只补最近一档，当前快照不能充当已经错过的盘中数据。
    return max(targets)


def parse(name, text):
    match = re.fullmatch(rf"\s*window\.{FILES[name]}\s*=\s*(\{{.*\}})\s*;?\s*", text, re.S)
    if not match:
        raise ValueError(f"Invalid archive: {name}")
    data = json.loads(match[1])
    if name == SEMIS:
        if ("lium" in data or "quotes" in data or not data["market"]["days"]
                or data["market"]["date"] != data["market"]["days"][-1]
                or not all(data[k] for k in ("cloud", "gpu", "eps", "positions", "rates", "credit"))):
            raise ValueError("Invalid public semiconductor data")
        datetime.fromisoformat(data["checked"])
    elif name == CNN:
        if not data["history"] or not data["indicators"] or not 0 <= data["headline"]["score"] <= 100:
            raise ValueError("Invalid CNN data")
    elif name in EXTRA:
        EXTRA[name](data)
    else:
        codes = data["config"]["codes"]
        if len(codes) != (10 if name.endswith("official") else 5) or not data["series"]["TOTAL"]:
            raise ValueError(f"Invalid ETF data: {name}")
        for code in codes:
            if not data["series"][code] or not data["funds"][code]:
                raise ValueError(f"Missing {code}")
    return data


def stamp(name, data):
    if name == SEMIS:
        return data["checked"], data["market"]["date"]
    if name == CNN:
        return data["asOf"], data["updated"]
    if name in EXTRA:
        return data["days"][-1], data["config"].get("checkedFor", "")
    return data["config"]["latest"], data["totalFund"]["latestDate"]


def complete(data, target):
    last = data["series"]["TOTAL"][-1]
    return (last["date"] <= target and last["date"] == data["config"]["latest"]
            and last["share"] is not None
            and all(data["series"][c][-1]["close"] is not None for c in data["config"]["codes"]))


def fresh(source, archives, target):
    if source == "semis":
        data = archives[SEMIS]
        return datetime.fromisoformat(data["checked"]) >= target and not data["failed"]
    if source == "cnn":
        return datetime.fromisoformat(archives[CNN]["updated"]) >= target
    day = target.date().isoformat()
    return all(data["config"].get("checkedFor", "") >= day or
               (name in EXTRA and data["days"][-1] >= day) or
               (name not in EXTRA and data["totalFund"]["latestDate"] >= day and data["config"]["latest"] >= day)
               for name, data in archives.items() if belongs(name, source))


def save(name, data):
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    Path(f"web/{name}.js").write_text(f"window.{FILES[name]} = {payload};", encoding="utf-8")


def belongs(name, source):
    return source == {CNN: "cnn", SEMIS: "semis"}.get(name, "etf")


def published(name):
    raw = subprocess.check_output([
        "curl", "-fsSL", "--retry", "1", "--max-time", "25",
        f"https://bullrun-c80.pages.dev/{name}.js?run={os.environ['GITHUB_RUN_ID']}-{time.time_ns()}",
    ])
    text = raw.decode("utf-8")
    if (name in EXTRA and text.lower().startswith("<!doctype html>")
            and any(title in text for title in (
                "<title>恐慌与贪婪指数</title>",
                "<title>恐慌与贪婪指数 | CycWatch</title>",
            ))):
        return None
    # Pages serves index.html with HTTP 200 until this new archive's first deployment.
    # Verification still requires the actual JSON, never the local fallback.
    if name == SEMIS and "<title>市场周期监控-首页</title>" in text and text.lower().startswith("<!doctype html>"):
        return None
    return parse(name, text)


def restore(source, publishing=False):
    archives = {}
    for name in FILES:
        if not publishing and not belongs(name, source):
            continue
        live = published(name)
        local = parse(name, Path(f"web/{name}.js").read_text(encoding="utf-8"))
        if live is None:
            if source != "site" or (name != SEMIS and name not in EXTRA):
                raise ValueError(f"Missing published archive: {name}")
            data = local
        else:
            data = max([live, local], key=lambda item: stamp(name, item))
        if publishing and belongs(name, source):
            incoming = parse(name, Path(f"incoming/{name}.js").read_text(encoding="utf-8"))
            if stamp(name, incoming) < stamp(name, data):
                raise ValueError(f"Outdated collection: {name}")
            data = incoming
        if name == "data_etf_official" and isinstance(data, dict):
            prepare_official(data)
        if name == CNN and isinstance(data, dict):
            # 静态发布也必须对最新云端存档应用交易日历，不回退快照或发起采集。
            prepare_history(data, seed=local)
        # 首次发布新板块时，保留线上更新的行情和本地新板块的初始历史。
        if name == SEMIS and isinstance(data, dict):
            for section in ("buybacks", "cta"):
                if not data.get(section) and local.get(section):
                    data = {**data, section: local[section]}
            # 首次上线时，给较新的云端财报补上市值，保留该公司的线上回购记录。
            for key, company in data.get("buybacks", {}).items():
                cap = local.get("buybacks", {}).get(key, {}).get("cap")
                if cap and company.get("rows") and not company.get("cap"):
                    company["cap"] = cap
            # A newer semiconductor snapshot may still carry the previous model schema.
            seed, current = local.get("cta", {}), data.get("cta", {})
            if seed.get("version", 1) > current.get("version", 1):
                data = {**data, "cta": seed}
            if publishing and source in ("site", "semis") and seed.get("version") == 3:
                check_cta(data["cta"])
        print(name, stamp(name, data))
        save(name, data)
        archives[name] = data
    return archives


def check_cta(model):
    """Do not publish a mixed model, incomplete chart or invalid scenario."""
    days = model["days"]
    if model["version"] != 3 or days[-1] != model["date"] or days != sorted(set(days)):
        raise ValueError("Invalid CTA history")
    for key in ("SPX", "NDX", "RUT", "SOX"):
        row = model["tickers"][key]
        if (len(row["exposure"]) != len(days) or len(row["performance"]) != len(days)
                or row["net"] != row["exposure"][-1] or len(row["signals"]) != 3
                or len(row["trend"]) != len(days)
                or abs(row["trend"][-1] - sum(s["signal"] for s in row["signals"])/3) > .001
                or not all(-100 <= x <= 100 for field in ("trend","exposure") for x in row[field])
                or [ma["days"] for ma in row["averages"]] != [50,120,200]
                or any(not ma["value"] > 0 for ma in row["averages"])):
            raise ValueError(f"Invalid CTA series for {key}")
        if key in model["reference"].get("tff", {}) and not row.get("comparison"):
            raise ValueError(f"Missing CTA comparison for {key}")
        for horizon in ("5", "21"):
            h = int(horizon)
            expected = len(range(days.index(model["anchor"]) % h, len(days)-h, h))
            for kind in ("samples", "trendSamples"):
                sample = row[kind][horizon]
                groups = [sample[k] for k in ("long","flat","short")]
                if (sample["all"]["n"] != expected or sum(g["n"] for g in groups) != expected
                        or any(not (0 <= g["hits"]["10"] <= g["hits"]["5"] <= g["hits"]["3"] <= g["n"])
                               for g in groups)
                        or any(sum(g["hits"][p] for g in groups) != sample["all"]["hits"][p]
                               for p in ("3","5","10"))):
                    raise ValueError(f"Invalid CTA risk counts for {key}")
            block = row["scenarios"][horizon]
            if (len(block["custom"]) != 41 or len(block["standard"]) != 3
                    or block["custom"][20] != block["standard"][1]
                    or any(not (p["low"] <= p["delta"] <= p["high"] and -100 <= p["exposure"] <= 100)
                           for p in block["standard"] + block["custom"])):
                raise ValueError(f"Invalid CTA scenario for {key}")


def verify():
    for attempt in range(4):
        pending = []
        for name in FILES:
            expected = parse(name, Path(f"web/{name}.js").read_text(encoding="utf-8"))
            if published(name) != expected:
                pending.append(name)
        if not pending:
            print("Published archives verified")
            return
        if attempt < 3:
            time.sleep(5)
    raise RuntimeError(f"Publication not confirmed: {pending}")


def prepare(source):
    archives = restore(source)

    now = datetime.now(BJT)
    target = due(now, source)
    event = os.environ["GITHUB_EVENT_NAME"]
    # 复用工作流继承调用者事件。独立时钟的 dispatch 也必须去重。
    automatic = event == "schedule" or bool(os.getenv("CLOCK_TRIGGER"))
    run = not automatic or not fresh(source, archives, target)
    print(f"{source} Beijing={now} due={target} event={event} run={run}")
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        print(f"run={str(run).lower()}", file=out)
    with open(os.environ["GITHUB_ENV"], "a") as env:
        print("DAILY_TARGET=" + target.date().isoformat(), file=env)
        for name, data in archives.items():
            print(f"BASE_{name}={stamp(name, data)[0]}", file=env)
        if source == "cnn" and automatic and run:
            seconds = int(os.environ["CNN_WINDOW_MINUTES"]) * 60
            print(f"CNN_AT={int(target.timestamp()) + random.randint(0, seconds)}", file=env)


def validate(source):
    day = os.environ["DAILY_TARGET"]
    etf_dates = None
    for name in FILES:
        if not belongs(name, source):
            continue
        data = parse(name, Path(f"web/{name}.js").read_text(encoding="utf-8"))
        latest = stamp(name, data)[0]
        if latest < os.environ["BASE_" + name]:
            raise ValueError(f"{name} regressed to {latest}")
        if name in EXTRA:
            if os.environ.get(name.split("_")[-1].upper() + "_OUTCOME") == "failure":
                print(f"::warning::{name} 采集失败，保留原归档和检查时间，等待下次漏跑补采")
                continue
            if not etf_dates or data["days"] != etf_dates[-len(data["days"]):] or latest > day:
                raise ValueError(f"{name} 未覆盖同一沪深交易日历")
            data["config"]["checkedFor"] = day
            save(name, data)
        elif source == "etf":
            base = os.environ["BASE_" + name]
            for code in data["config"]["codes"]:
                rows = data["series"][code]
                dates = [r["date"] for r in rows]
                if etf_dates is None:
                    etf_dates = dates
                if dates != etf_dates or dates != sorted(set(dates)):
                    raise ValueError(f"{name}: {code} inconsistent mainland trading calendar")
                for row in rows:
                    if row["date"] > base or row["date"] == latest:
                        for field in ("share", "close"):
                            if row.get(field) is None:
                                raise ValueError(f"{name}: {row['date']} {code} missing {field}")
            if not complete(data, day):
                raise ValueError(f"{name}: incomplete trading day {data['series']['TOTAL'][-1]['date']}")
            data["config"]["checkedFor"] = day
            save(name, data)
        if source == "cnn":
            series = {"headline": data["history"]}
            series.update({k: v["series"] for k, v in data["indicators"].items()})
            for key, rows in series.items():
                present = {r["date"] for r in rows if r.get("value") is not None}
                if not present:
                    raise ValueError(f"CNN empty series: {key}")
                start, end = min(present), max(present)
                missing = [d for d in data["tradingDays"] if start < d < end and d not in present]
                if missing:
                    print(f"::warning::CNN {key}: {len(missing)} missing sessions, latest {missing[-5:]}")
        print(f"{name} checked for {day}, latest={latest}")


if __name__ == "__main__":
    action = sys.argv[1]
    if action == "route":
        route()
    elif action == "verify":
        verify()
    elif action == "publish":
        plan()
        restore(sys.argv[2], publishing=True)
    else:
        {"prepare": prepare, "validate": validate}[action](sys.argv[2])
