@echo off
REM Menjalankan server Kasir Buket di komputer Windows (uji coba / server di toko).
REM Syarat: Node.js 22 LTS atau lebih baru (https://nodejs.org).
REM v1.13: bila server berhenti karena galat, jendela ini memulai ulang server otomatis dalam 5 detik.
REM        Catatan galat: data\logs\server-YYYY-MM-DD.log (juga bisa dibaca owner di Pengaturan › Log server).
cd /d "%~dp0\..\server"
set PORT=8080
set HOST=0.0.0.0
set DATA_DIR=%~dp0\..\data
set STATIC_DIR=%~dp0\..\app\dist
echo Buka http://localhost:8080 di browser. Dari HP satu WiFi: http://IP-KOMPUTER:8080
:mulai
node --disable-warning=ExperimentalWarning src\index.js
set KODE=%ERRORLEVEL%
if "%KODE%"=="0" goto selesai
if "%KODE%"=="3" goto selesai
echo.
echo [%date% %time%] Server berhenti tidak normal (kode %KODE%). Dimulai ulang dalam 5 detik. Tutup jendela ini untuk berhenti.
timeout /t 5 /nobreak >nul
goto mulai
:selesai
pause
