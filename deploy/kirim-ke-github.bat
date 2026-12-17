@echo off
rem Kirim perubahan kode ke GitHub TANPA menyalakan server di PC (server sudah di VPS).
rem Pesan commit dibaca dari deploy\pesan-commit.txt bila ada.
cd /d "%~dp0.."
set LOG=deploy\kirim-ke-github.log
echo ===== %date% %time% ===== > %LOG%
git add -A >> %LOG% 2>&1
if exist deploy\pesan-commit.txt (git commit -F deploy\pesan-commit.txt >> %LOG% 2>&1) else (git commit -m "pembaruan" >> %LOG% 2>&1)
git push >> %LOG% 2>&1
if errorlevel 1 (echo PUSH GAGAL >> %LOG%) else (echo PUSH OK >> %LOG%)
git log --oneline -1 >> %LOG%
type %LOG%
pause
