import json, sys

print("=== 官军 ETF 各数据源最新日期 ===")
print("TODAY: 2026-12-09")
print()
d = json.loads(open("web/data_etf_official.js","r",encoding="utf-8").read().split("=",1)[1].rstrip(" ;"))
for c in ["510050","510300","510310","510330","510500","512100","588000","588080","159919","159915"]:
    f = d["FUNDS"][c]
    s = d["SERIES"][c]
    shares = [r for r in s if r.get("share") is not None]
    closes = [r for r in s if r.get("close") is not None]
    navs = [r for r in s if r.get("nav") is not None]
    print(f"{f['name']:18s} [{f['exchange']}]  share={shares[-1]['date'] if shares else '-'}  close={closes[-1]['date'] if closes else '-'}  nav={navs[-1]['date'] if navs else '-'}")

print()
print("=== 纳指 ETF 各数据源最新日期 ===")
d = json.loads(open("web/data_etf_nasdaq.js","r",encoding="utf-8").read().split("=",1)[1].rstrip(" ;"))
for c in ["159941","513100","159501","513300","159632"]:
    f = d["FUNDS"][c]
    s = d["SERIES"][c]
    shares = [r for r in s if r.get("share") is not None]
    closes = [r for r in s if r.get("close") is not None]
    navs = [r for r in s if r.get("nav") is not None]
    print(f"{f['name']:16s} [{f['exchange']}]  share={shares[-1]['date'] if shares else '-'}  close={closes[-1]['date'] if closes else '-'}  nav={navs[-1]['date'] if navs else '-'}")
