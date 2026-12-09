import requests, re
from pathlib import Path

ua = "Mozilla/5.0 Chrome/132"
WEB = Path(r"D:\AAAIworkplace\TraeCode\etf-cycwatch\web")

# 抓原站 official-app.js
for name in ["official-app.js", "etf-app.js"]:
    url = f"http://www.telexsemi.cn/cycwatch/{name}"
    r = requests.get(url, headers={"User-Agent": ua, "Referer": "http://www.telexsemi.cn/"}, timeout=15)
    out = WEB / f"_orig_{name}"
    out.write_text(r.text, encoding="utf-8")
    print(f"✓ {name}: {r.status_code} {len(r.text)} 字节")

# 在 official-app.js 里找 detectSegments / segThreshold / 异常区间 相关逻辑
text = (WEB / "_orig_official-app.js").read_text(encoding="utf-8")

# 1. 找 detectSegments 函数
seg_match = re.search(r'(function\s+detectSegments[\s\S]*?^\})', text, re.MULTILINE)
if seg_match:
    print("\n=== detectSegments ===")
    print(seg_match.group(0)[:2000])
else:
    # 找相关关键词
    for kw in ["detectSegments", "异常区间", "segThreshold", "rolling", "segments", "threshold", "日均"]:
        idx = text.find(kw)
        if idx >= 0:
            print(f"\n=== 关键词 '{kw}' (位置 {idx}) ===")
            print(text[max(0,idx-50):idx+400])

# 2. 找 hoverDate / mouseout / 交互逻辑
for kw in ["hoverDate", "mouseout", "activeDate", "getZr", "on('click'", "on('updateAxisPointer'"]:
    idx = text.find(kw)
    if idx >= 0:
        print(f"\n=== '{kw}' (位置 {idx}) ===")
        print(text[max(0,idx-80):idx+300])
