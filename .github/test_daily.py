import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import daily


class DailyTest(unittest.TestCase):
    def test_schedule(self):
        primary, entries = daily.plan()
        for cron, sources in entries.items():
            with tempfile.TemporaryDirectory() as tmp:
                output = Path(tmp) / "out"
                with patch.dict(os.environ, TRIGGER=cron, GITHUB_OUTPUT=str(output),
                                CNN_WINDOW_MINUTES="10"):
                    daily.route()
                for source in primary:
                    self.assertIn(f"{source}={str(source in sources).lower()}", output.read_text())

    def test_change_and_weekend(self):
        import re
        text = daily.SCHEDULE.read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp) / "schedule.yml"
            config.write_text(re.sub(r'cron: .*? # etf-main', 'cron: "30 21 * * 1-5" # etf-main',
                                     text), encoding="utf-8")
            for now, day in [("2026-12-18T21:29", 17), ("2026-12-18T21:30", 18),
                             ("2026-12-19T06:00", 18), ("2026-12-21T08:00", 18)]:
                target = daily.due(datetime.fromisoformat(now+"+08:00"), "etf", config)
                self.assertEqual((target.day, target.hour, target.minute), (day, 21, 30))

    def test_parallel_results(self):
        for order in [("etf", "cnn"), ("cnn", "etf")]:
            live = {name: 1 for name in daily.FILES}
            def read(path, **kwargs):
                return 2 if path.parent.name == "incoming" else 0
            with patch.object(daily, "published", side_effect=live.__getitem__), \
                 patch.object(Path, "read_text", read), \
                 patch.object(daily, "parse", side_effect=lambda name, value: value), \
                 patch.object(daily, "stamp", side_effect=lambda name, value: value), \
                 patch.object(daily, "save"):
                for source in order:
                    live.update(daily.restore(source, publishing=True))
                self.assertEqual(set(live.values()), {2})
                self.assertEqual(daily.restore("site", publishing=True), live)
                live[daily.CNN] = 3
                with self.assertRaises(ValueError):
                    daily.restore("cnn", publishing=True)


if __name__ == "__main__":
    unittest.main()
