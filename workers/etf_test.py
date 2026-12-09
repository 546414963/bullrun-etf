# Cloudflare Python Worker — BullRun ETF Monitor
# 先测基础功能，再逐步加 akshare 依赖

from workers import WorkerEntrypoint, Response


class Default(WorkerEntrypoint):
    """HTTP 接口 + Cron 定时任务"""

    async def fetch(self, request):
        """HTTP 请求处理"""
        # 获取 URL path
        url = request.url
        path = url.split("?")[0].rstrip("/").split("/")[-1]

        if path == "health" or path == "test":
            return Response(self._test_packages(), headers={"content-type": "text/plain; charset=utf-8"})
        elif path == "cron":
            # 手动触发 Cron 测试
            return Response("Cron endpoint ready — will be triggered by schedule", headers={"content-type": "text/plain; charset=utf-8"})
        else:
            body = self._test_packages()
            return Response(body, headers={"content-type": "text/plain; charset=utf-8"})

    def _test_packages(self):
        """测试可用的 Python 包"""
        results = []
        try:
            import sys
            results.append(f"✅ Python {sys.version}")
        except Exception as e:
            results.append(f"❌ sys: {e}")

        try:
            import workers
            results.append(f"✅ workers SDK OK")
        except Exception as e:
            results.append(f"❌ workers: {e}")

        try:
            import json
            results.append("✅ json OK")
            results.append(f"json test: {json.dumps({'hello': 'world'})}")
        except Exception as e:
            results.append(f"❌ json: {e}")

        try:
            import math
            results.append(f"✅ math OK: pi={math.pi:.4f}")
        except Exception as e:
            results.append(f"❌ math: {e}")

        return "\n".join(results)

    async def scheduled(self, controller, env, ctx):
        """Cron 定时触发"""
        scheduled_time = getattr(controller, 'scheduledTime', 'unknown')
        print(f"Cron fired at {scheduled_time}")
        # 实际采集逻辑后续填


# 备用 handler（不用 SDK 时的简单接口）
async def handle(request):
    """fallback handler"""
    return Response("Default handler — SDK mode available",
                    headers={"content-type": "text/plain"})
