"""Build one UTC Cloudflare trigger from the Beijing collection windows."""
import json
from pathlib import Path

from daily import plan


def config():
    hours, minutes, weekdays = set(), set(), set()
    times = []
    primary, entries = plan()
    seasonal = {s: plan(active=s)[0]["cnn"] for s in ("summer", "winter")}
    slots = ((source, slot) for source in ("etf", "cnn") for slot in primary[source])
    for source, (hour, minute, days) in slots:
        hours.add((hour - 8) % 24)
        minutes.add(minute)
        # Cloudflare uses 1=Sunday. Before 08:00 Beijing it is still yesterday UTC.
        weekdays.update((d - int(hour < 8)) % 7 + 1 for d in days)
        cron = next(c for c, sources in entries.items() if source in sources and
                    list(map(int, c.split()[:2])) == [minute, hour] and
                    c.endswith(f"{days.start}-{days.stop-1}"))
        times.append(dict(hour=hour, minute=minute, days=list(days), cron=cron))
        if source == "cnn":
            valid = [s for s, slots in seasonal.items() if (hour, minute, days) in slots]
            if len(valid) == 1:
                times[-1]["season"] = valid[0]
    def field(values):
        return ",".join(map(str, sorted(values)))
    return {
        "name": "bullrun-daily-clock",
        "main": "clock.mjs",
        "compatibility_date": "2025-06-01",
        "workers_dev": False,
        "preview_urls": False,
        "triggers": {"crons": [f"{field(minutes)} {field(hours)} * * {field(weekdays)}"]},
        "vars": {"TIMES": times},
    }


if __name__ == "__main__":
    settings = config()
    print(settings["triggers"])
    Path("workers/clock.json").write_text(json.dumps(settings), encoding="utf-8")
