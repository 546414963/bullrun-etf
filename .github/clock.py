"""Generate a single UTC trigger. Workers checks the exact Beijing date and minute."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from daily import plan


def config(probe=None):
    hours, minutes = set(), set()
    times = []
    primary, entries = plan()
    seasonal = {s: plan(active=s)[0]["cnn"] for s in ("summer", "winter")}
    for source, slots in primary.items():
        for hour, minute, days in slots:
            cron = next(c for c, sources in entries.items() if source in sources and
                        list(map(int, c.split()[:2])) == [minute, hour] and
                        c.endswith(f"{days.start}-{days.stop-1}"))
            item = dict(hour=hour, minute=minute, days=list(days), cron=cron)
            if source == "cnn":
                valid = [s for s, slots in seasonal.items() if (hour, minute, days) in slots]
                if len(valid) == 1:
                    item["season"] = valid[0]
            times.append(item)
            for delay in (0, 5):
                h, m = divmod(((hour-8)*60 + minute + delay) % 1440, 60)
                hours.add(h)
                minutes.add(m)
    variables = {"TIMES": times}
    if probe:
        # A one-time, non-collecting dispatch proves the deployed scheduled handler works.
        variables["PROBE"] = probe
        for stamp in probe["minutes"]:
            when = datetime.fromtimestamp(stamp*60, timezone.utc)
            hours.add(when.hour)
            minutes.add(when.minute)

    def field(values):
        return ",".join(map(str, sorted(values)))
    return {
        "name": "bullrun-daily-clock",
        "main": "clock.mjs",
        "compatibility_date": "2025-06-01",
        "workers_dev": False,
        "preview_urls": False,
        "observability": {"enabled": True},
        "triggers": {"crons": [f"{field(minutes)} {field(hours)} * * *"]},
        "vars": variables,
    }


if __name__ == "__main__":
    probe = None
    if len(sys.argv) > 1:
        now = int(datetime.now(timezone.utc).timestamp() // 60)
        probe = dict(id=sys.argv[1], minutes=[now+i for i in (3, 8, 16)])
    settings = config(probe)
    print(settings["triggers"])
    Path("workers/clock.json").write_text(json.dumps(settings), encoding="utf-8")
