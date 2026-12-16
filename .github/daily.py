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

BJT = timezone(timedelta(hours=8))
FILES = {
    "data_etf_official": "ETF_OFFICIAL_CONFIG",
    "data_etf_nasdaq": "ETF_NASDAQ_CONFIG",
    "data_fear_greed": "CNN_FNG_DATA",
}
CNN = "data_fear_greed"


def due(now, source):
    # GitHub 可能延迟到次日。按北京时间寻找已到期的最近一次工作日任务。
    hour, minute = (19, 55) if source == "cnn" else (20, 0)
    target = now.astimezone(BJT).replace(hour=hour, minute=minute, second=0, microsecond=0)
    while target > now or target.weekday() >= 5:
        target -= timedelta(days=1)
    return target


def parse(name, text):
    match = re.fullmatch(rf"\s*window\.{FILES[name]}\s*=\s*(\{{.*\}})\s*;?\s*", text, re.S)
    if not match:
        raise ValueError(f"Invalid archive: {name}")
    data = json.loads(match[1])
    if name == CNN:
        if not data["history"] or not data["indicators"] or not 0 <= data["headline"]["score"] <= 100:
            raise ValueError("Invalid CNN data")
    else:
        codes = data["config"]["codes"]
        if len(codes) != (10 if name.endswith("official") else 5) or not data["series"]["TOTAL"]:
            raise ValueError(f"Invalid ETF data: {name}")
        for code in codes:
            if not data["series"][code] or not data["funds"][code]:
                raise ValueError(f"Missing {code}")
    return data


def stamp(name, data):
    if name == CNN:
        return data["asOf"], data["updated"]
    return data["config"]["latest"], data["totalFund"]["latestDate"]


def complete(data, target):
    last = data["series"]["TOTAL"][-1]
    return (last["date"] <= target and last["date"] == data["config"]["latest"]
            and last["share"] is not None
            and all(data["series"][c][-1]["close"] is not None for c in data["config"]["codes"]))


def fresh(source, archives, target):
    if source == "cnn":
        return datetime.fromisoformat(archives[CNN]["updated"]) >= target
    day = target.date().isoformat()
    return all(data["config"].get("checkedFor", "") >= day or
               (data["totalFund"]["latestDate"] >= day and data["config"]["latest"] >= day)
               for name, data in archives.items() if name != CNN)


def save(name, data):
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    Path(f"web/{name}.js").write_text(f"window.{FILES[name]} = {payload};", encoding="utf-8")


def prepare(source):
    archives = {}
    for name in FILES:
        # 站点为全目录发布。同步失败时终止，禁止用仓库旧文件覆盖线上。
        raw = subprocess.check_output([
            "curl", "-fsSL", "--retry", "1", "--max-time", "25",
            f"https://bullrun-c80.pages.dev/{name}.js?run={os.environ['GITHUB_RUN_ID']}",
        ])
        live = parse(name, raw.decode("utf-8"))
        local = parse(name, Path(f"web/{name}.js").read_text(encoding="utf-8"))
        data = max([live, local], key=lambda item: stamp(name, item))
        print(name, stamp(name, data))
        save(name, data)
        archives[name] = data

    now = datetime.now(BJT)
    target = due(now, source)
    event = os.environ["GITHUB_EVENT_NAME"]
    needed = event == "workflow_dispatch" or not fresh(source, archives, target)
    run = event == "push" or needed
    print(f"{source} Beijing={now} due={target} event={event} run={run}")
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        print(f"run={str(run).lower()}", file=out)
    with open(os.environ["GITHUB_ENV"], "a") as env:
        print("DAILY_TARGET=" + target.date().isoformat(), file=env)
        for name, data in archives.items():
            print(f"BASE_{name}={stamp(name, data)[0]}", file=env)
    if source == "cnn" and event == "schedule" and needed:
        # 只有当天正常窗口才随机等待，迟到的补采立即执行。
        wait = (target - now).total_seconds() + random.randint(0, 600)
        if 0 < wait <= 600:
            time.sleep(wait)


def validate(source):
    day = os.environ["DAILY_TARGET"]
    for name in FILES:
        if (name == CNN) != (source == "cnn"):
            continue
        data = parse(name, Path(f"web/{name}.js").read_text(encoding="utf-8"))
        latest = stamp(name, data)[0]
        if latest < os.environ["BASE_" + name]:
            raise ValueError(f"{name} regressed to {latest}")
        if name != CNN:
            if not complete(data, day):
                raise ValueError(f"{name}: incomplete trading day {data['series']['TOTAL'][-1]['date']}")
            data["config"]["checkedFor"] = day
            save(name, data)
        print(f"{name} checked for {day}, latest={latest}")


if __name__ == "__main__":
    {"prepare": prepare, "validate": validate}[sys.argv[1]](sys.argv[2])
