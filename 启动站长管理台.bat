@echo off
chcp 65001 >nul
title 站长管理台 - 尸尸大王的小站
cd /d "%USERPROFILE%\Desktop\sisi-blog"
if not exist "admin\server.js" (
  echo 找不到 admin\server.js，确认博客目录还在桌面 sisi-blog。
  pause
  exit /b
)
echo.
echo   站长管理台启动中……浏览器会自动打开 http://127.0.0.1:4771
echo   关掉这个黑窗口就等于关掉管理台。
echo.
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:4771'"
"%USERPROFILE%\Tools\nodejs\node.exe" "admin\server.js"
echo.
echo   （管理台已停止，按任意键关闭窗口）
pause >nul
