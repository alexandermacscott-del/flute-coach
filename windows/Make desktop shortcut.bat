@echo off
rem One-time setup: puts a "Flute Coach" shortcut with the flute logo on your desktop.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d='C:\Users\thetr\flute-coach'; $s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Flute Coach.lnk'); $s.TargetPath=$d+'\Flute Coach.bat'; $s.WorkingDirectory=$d; $s.IconLocation=$d+'\flute-coach.ico,0'; $s.WindowStyle=7; $s.Description='Bamboo Flute Coach'; $s.Save()"
echo Done. Look for Flute Coach on your desktop.
pause
