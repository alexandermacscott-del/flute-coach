@echo off
rem Flute Coach: start the local server and open the app (mic works on localhost).
rem server.py also saves the practice log to practice-log.json in this folder.
cd /d "C:\Users\thetr\flute-coach"
start "Flute Coach server - close this to stop" /min python server.py
timeout /t 2 /nobreak >nul
start "" "http://localhost:8000/flute-coach.html"
