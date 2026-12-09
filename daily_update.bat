@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

REM ==== config ====
set "ROOT=D:\AAAIworkplace\TraeCode\etf-cycwatch"
set "PY=D:\AAAIworkplace\miniforge_envs\python312\python.exe"
set "SITE_ID=37ojwmbc5339od9dcau"

REM ==== log ====
set "LOG_DIR=%ROOT%\logs"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"
for /f "tokens=2 delims==" %%a in ('wmic os get localdatetime /value') do set "DT=%%a"
set "LOG=%LOG_DIR%\upd_%DT:~0,14%.log"

echo === ETF Daily Update %DT:~0,8% === >> "%LOG%"

cd /d "%ROOT%"

REM --- step 1: official ---
echo [1/4] official... >> "%LOG%"
"%PY%" "%ROOT%\_quick_build.py" official >> "%LOG%" 2>&1
if errorlevel 1 ( echo FAIL official >> "%LOG%" & goto :END )

REM --- step 2: nasdaq ---
echo [2/4] nasdaq... >> "%LOG%"
"%PY%" "%ROOT%\_quick_build.py" nasdaq >> "%LOG%" 2>&1
if errorlevel 1 ( echo FAIL nasdaq >> "%LOG%" & goto :END )

REM --- step 3: pack ---
echo [3/4] pack... >> "%LOG%"
set "SRC=%TEMP%\traeupd_%RANDOM%%RANDOM%"
mkdir "%SRC%\public" 2>nul
copy /y "%ROOT%\web\*.html" "%SRC%\public\" >nul
copy /y "%ROOT%\web\*.js"   "%SRC%\public\" >nul
copy /y "%ROOT%\web\*.css" "%SRC%\public\" >nul
echo {} > "%SRC%\exec.json"

REM --- step 4: deploy ---
echo [4/4] deploy... >> "%LOG%"
cmd.exe /d /s /c ""C:\Users\Administrator\.trae-cn\plugins\trae-remote-official\deployment\0.0.43\skills\deployment\bin\win32-x64\trae-deploy.exe" deployments create --site-id %SITE_ID% --title Daily --description DailyAuto --type static-web --source-dir "%SRC%" --execution-config "%SRC%\exec.json" --app-tags 234,289 >> "%LOG%" 2>&1"

timeout /t 20 /nobreak >nul
rmdir /s /q "%SRC%" 2>nul

:END
echo done >> "%LOG%"
