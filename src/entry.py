# Cloudflare Python Worker — akshare 能力验证 v2
# 先验证 scheduled 能跑 → 再逐步装包 → 每步写 KV
# Worker 免费版 CPU limit 10ms！micropip install 必须预 vendor

import json, traceback, sys
from datetime import datetime, timezone, timedelta
from workers import WorkerEntrypoint, Response

BJ = timezone(timedelta(hours=8))
_bj = lambda: datetime.now(BJ).strftime("%H:%M:%S")

async def _log(env, step, status, msg="", err=None):
    entry = {"t": _bj(), "s": step, "st": status, "m": msg}
    if err:
        entry["e"] = str(err)[:200]
    raw = await env.bullrun_log.get("v2:log") or "[]"
    try: logs = json.loads(raw)
    except: logs = []
    logs.append(entry)
    await env.bullrun_log.put("v2:log", json.dumps(logs[-30:]))
    await env.bullrun_log.put("v2:last", json.dumps(entry, ensure_ascii=False))

class Default(WorkerEntrypoint):
    async def fetch(self, request):
        url = request.url.split("?")[0].rstrip("/").split("/")[-1]
        if url == "log":
            raw = await self.env.bullrun_log.get("v2:log") or "(no log)"
            raw2 = await self.env.bullrun_log.get("v2:last") or ""
            return Response(f"=== v2:last ===\n{raw2}\n\n=== v2:log ===\n{raw}",
                           headers={"content-type": "text/plain; charset=utf-8"})
        if url == "clear":
            await self.env.bullrun_log.delete("v2:log")
            await self.env.bullrun_log.delete("v2:last")
            return Response("cleared", headers={"content-type": "text/plain"})
        if url == "sched":
            # 手动模拟 scheduled
            await _test_scheduled(self.env)
            return Response("done", headers={"content-type": "text/plain"})
        return Response("endpoints:  /log  /clear  /sched", headers={"content-type": "text/plain"})

    async def scheduled(self, controller, env, ctx):
        await _test_scheduled(env)

async def _test_scheduled(env):
    """验证 scheduled handler + 逐步试包"""
    await _log(env, "init", "OK", f"py={sys.version}")

    # Step 1: 标准库
    try:
        import json, math, re, datetime
        await _log(env, "stdlib", "OK")
    except Exception as e:
        await _log(env, "stdlib", "FAIL", err=e); return

    # Step 2: workers SDK
    try:
        import workers
        await _log(env, "workers", "OK")
    except Exception as e:
        await _log(env, "workers", "FAIL", err=e)

    # Step 3: 预 vendor 的包（python_modules/ 里应该已经有了）
    for pkg in ["numpy", "pandas", "requests", "beautifulsoup4", "lxml"]:
        try:
            m = __import__(pkg)
            v = getattr(m, "__version__", "?")
            await _log(env, pkg, "OK", v)
        except Exception as e:
            await _log(env, pkg, "FAIL", err=e)

    # Step 4: akshare（如果 curl_cffi 不存在应该 import 失败）
    try:
        import akshare as ak
        v = getattr(ak, "__version__", "?")
        await _log(env, "akshare", "OK", v)
    except Exception as e:
        await _log(env, "akshare", "FAIL_IMPORT", err=e)

    # Step 5: 如果 akshare 能 import，试调接口
    try:
        import akshare as ak
        df = ak.fund_etf_hist_sina(symbol="sh510300")
        await _log(env, "akshare_call", "OK", f"rows={len(df)}, last={df.iloc[-1]['date'] if len(df)>0 else 'empty'}")
    except Exception as e:
        await _log(env, "akshare_call", "FAIL_CALL", err=e)

    await _log(env, "DONE", "OK", "test complete")


async def handle(request):
    return Response("v2 worker", headers={"content-type": "text/plain"})
