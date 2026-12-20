@echo off
setlocal
set "ENDPOINT="
pushd "%~dp0" || exit /b 1
if not exist compose.yaml (
  echo Missing compose.yaml. Extract the entire quickstart folder.
  goto fail
)
call docker info >nul 2>&1
if errorlevel 1 (
  echo Start Docker Desktop in Linux container mode, then retry.
  goto fail
)
call docker compose -f compose.yaml up -d --wait --wait-timeout 120
if errorlevel 1 (
  echo Startup failed. Check Docker Compose, the image download and the port.
  call docker compose -f compose.yaml ps
  goto fail
)
for /f "tokens=*" %%A in ('docker compose -f compose.yaml port babycare 3000') do set "ENDPOINT=%%A"
if not defined ENDPOINT goto fail
echo BabyCare http://%ENDPOINT%
if "%ENDPOINT:~0,10%"=="127.0.0.1:" start "" "http://%ENDPOINT%"
choice /c YN /m "Afficher le mot de passe familial / Show family password"
if errorlevel 2 goto done
if errorlevel 1 call docker compose -f compose.yaml exec -T babycare cat /data/.auth-password
:done
pause
popd
exit /b 0
:fail
pause
popd
exit /b 1
