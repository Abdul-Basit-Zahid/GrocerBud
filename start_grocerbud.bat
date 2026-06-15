@echo off
color 0A
echo =========================================
echo          STARTING GROCERBUD API
echo =========================================
echo.

echo Starting Python Backend API on Port 8001...
start "GrocerBud Backend" cmd /k "cd backend && venv\Scripts\python.exe -m uvicorn main:app --reload --port 8001"

echo.
echo =========================================
echo GrocerBud Backend is booting up!
echo The AI Parser is available for the Extension.
echo Make sure you have loaded the 'extension' folder in Chrome!
echo =========================================
pause
