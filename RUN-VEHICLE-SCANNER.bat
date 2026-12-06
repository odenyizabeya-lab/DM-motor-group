@echo off
title DM Motor Group - AI Vehicle Video Scanner
cd /d "C:\DMmotorgroup.com"
echo.
echo ============================================================
echo  DM MOTOR GROUP - AI VEHICLE VIDEO SCANNER
echo ============================================================
echo.
echo Scanning the original WhatsApp videos in:
echo   C:\Users\HP\Downloads
echo.
echo Nothing is deleted or changed. Already-scanned videos are skipped.
echo This can take a long time. You can close and run this again later.
echo.
node scripts\vehicle-video-scanner.mjs --folder "C:\Users\HP\Downloads" --limit 200 --upload-video
echo.
echo ============================================================
echo  Scan finished. Results are in the admin dashboard:
echo  https://dmmotorgroup.com/admin  -^>  AI Vehicle Video Scanner
echo ============================================================
echo.
pause
