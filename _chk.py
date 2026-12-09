import json, re
from pathlib import Path
WEB = Path(r"D:\AAAIworkplace\TraeCode\etf-cycwatch\web")
for fname in ["data_etf_official.js", "data_etf_nasdaq.js"]:
    raw = (WEB / fname).read_text(encoding="utf-8")
    cfg = json.loads(re.search(r"window\.\w+\s*=\s*(\{.*\});", raw, re.DOTALL).group(1))
    print(f"{fname}:")
    print(f"  config.latest    = {cfg['config']['latest']}")
    print(f"  totalFund.latestDate = {cfg['totalFund'].get('latestDate')}")
    print(f"  TOTAL 份额       = {cfg['totalFund'].get('latest')}")
    # 看一只基金
    for code, f in list(cfg['funds'].items())[:1]:
        print(f"  {code}.latestDate    = {f.get('latestDate')}  (有份额的最后日期)")
