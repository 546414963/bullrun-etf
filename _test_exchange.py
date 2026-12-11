"""重新测 SSE/SZSE 官方 ETF 份额接口"""
import requests, json, time

# ========= SSE 上交所 =========
print("=" * 60)
print("  SSE 上交所 ETF 份额接口")
print("=" * 60)

headers = {
    "Referer": "https://www.sse.com.cn/",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
}

# 试不同 SQL ID 和参数组合
tests_sse = [
    ("COMMON_SSE_ZQPZ_ETFZQ_SHARE_L", "productCode=510300"),
    ("COMMON_SSE_ZQPZ_ETFZQ_SHARE_L", "tradeDate=20261210"),
    ("COMMON_SSE_ZQPZ_ETFZQ_SHARE_L", "sqlId=COMMON_SSE_ZQPZ_ETFZQ_SHARE_L&pageHelp.pageSize=5&pageHelp.beginPage=1&tradeDate=20261210"),
    ("COMMON_SSE_ZQPZ_FUND_SHARE_L", "productCode=510300"),  # 换 SQL
]

for sql_id, params in tests_sse:
    url = f"https://query.sse.com.cn/commonQuery.do?isPagination=true&sqlId={sql_id}&{params}&pageHelp.pageSize=5&pageHelp.beginPage=1"
    try:
        r = requests.get(url, headers=headers, timeout=10)
        d = r.json()
        result = d.get("result") or d.get("pageHelp", {}).get("data")
        total = d.get("pageHelp", {}).get("total", "?")
        print(f"\n  SQL={sql_id}, params={params}")
        print(f"    result={result}, total={total}, errors={d.get('actionErrors')}")
    except Exception as e:
        print(f"  FAIL: {e}")
    time.sleep(0.5)

# 上交所 ETF 行情列表
print("\n--- SSE ETF 行情列表 ---")
url_list = "https://query.sse.com.cn/commonQuery.do?isPagination=true&sqlId=COMMON_SSE_ZQPZ_ETFZQ_SHARE_L&pageHelp.pageSize=50&pageHelp.beginPage=1&pageHelp.cacheSize=1"
try:
    r = requests.get(url_list, headers=headers, timeout=10)
    d = r.json()
    result = d.get("result")
    print(f"  类型: result={type(result)}, len={len(result) if result else 'null'}")
    if result:
        for row in result[:3]:
            print(f"    {row}")
except Exception as e:
    print(f"  FAIL: {e}")

# ========= SZSE 深交所 =========
print("\n" + "=" * 60)
print("  SZSE 深交所 ETF 份额接口")
print("=" * 60)

tests_szse = [
    # 基金行情
    ("1109", "tab1", ""),
    ("1019", "tab1", "code=159919"),
    ("1010", "tab1", "code=159919"),
    ("1110", "tab1", ""),  # ETF 列表
]

for catalog, tab, extra in tests_szse:
    url = f"https://www.szse.cn/api/report/ShowReport/data?SHOWTYPE=JSON&CATALOGID={catalog}&TABKEY={tab}&PAGENO=1{('&' + extra) if extra else ''}"
    try:
        r = requests.get(url, timeout=10)
        d = r.json()
        if isinstance(d, list) and len(d) > 0:
            meta = d[0].get("metadata", {})
            data = d[0].get("data", [])
            error = d[0].get("error", "")
            print(f"\n  CATALOGID={catalog}, error={error}")
            print(f"    records={meta.get('recordcount')}, data_len={len(data)}")
            if data:
                print(f"    cols={meta.get('cols')}")
                print(f"    first={data[0] if data else 'empty'}")
        else:
            print(f"\n  CATALOGID={catalog}: unexpected type {type(d)}")
    except Exception as e:
        print(f"  FAIL {catalog}: {e}")
    time.sleep(0.5)
