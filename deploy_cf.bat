@echo off
chcp 65001 >nul
REM ============================================================
REM Cloudflare Pages 部署脚本（静态页）
REM 前提：已 wrangler login 完成
REM ============================================================
setlocal
set "ROOT=D:\AAAIworkplace\TraeCode\etf-cycwatch"
set "SRC=%ROOT%\web"
set "PROJECT=bullrun"

echo === Cloudflare Pages 部署 ===
cd /d "%ROOT%"

where wrangler >nul 2>nul
if errorlevel 1 (
  echo [FAIL] wrangler 未找到，请先：
  echo   npm install -g wrangler
  echo   wrangler login
  goto :END
)

echo [1/1] 部署到 Cloudflare Pages...
wrangler pages deploy "%SRC%" --project-name "%PROJECT%" 2>&1

echo.
echo ✅ 完成！访问：https://%PROJECT%.pages.dev
echo.
echo 下一步：
echo   1. 登录 https://dash.cloudflare.com
echo   2. Workers ^& Pages → cycwatch → 看部署状态
echo   3. Security → WAF → IP Access Rules → Block 原站长 IP
echo   4. Analytics → Web Analytics → 看访问统计

:END
endlocal
