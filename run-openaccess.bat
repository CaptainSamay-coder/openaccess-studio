@echo off
setlocal
cd /d "c:\Users\Samay Ghosh\OneDrive\Desktop\Code & Scripts\OpenAccessStudio"
call npm run build
if errorlevel 1 exit /b %errorlevel%
.\node_modules\electron\dist\electron.exe .
