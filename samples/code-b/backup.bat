@echo off
setlocal EnableDelayedExpansion
rem Copies documents to the first removable drive it finds

set "SOURCE=%USERPROFILE%\Documents"
set "DRIVE="
for %%D in (D E F G H) do (
    if exist "%%D:\backup.txt" if not defined DRIVE set "DRIVE=%%D:"
)

if not defined DRIVE (
    echo No backup drive found. Put a file called backup.txt on it.
    pause
    exit /b 1
)

for /f "tokens=1-3 delims=/.- " %%a in ("%DATE%") do set "TODAY=%%c-%%b-%%a"
set "TARGET=%DRIVE%\Backup\%TODAY%"

echo Copying to %TARGET% ...
robocopy "%SOURCE%" "%TARGET%" /MIR /R:1 /W:1 /NFL /NDL /NP
if %ERRORLEVEL% GEQ 8 goto :failed

set /a COUNT=0
for /r "%TARGET%" %%F in (*) do set /a COUNT+=1
echo %COUNT% files are safe.
goto :eof

:failed
echo Something went wrong. Code %ERRORLEVEL%.
exit /b %ERRORLEVEL%
