@echo off
chcp 65001 >nul
title 临时公网地址 - 手机不在同一 WiFi 也能看
cd /d %~dp0

echo ============================================
echo   给手机看的临时公网地址（约 60 分钟有效）
echo ============================================
echo.

echo [1/2] 检查本地预览 4000 端口...
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue)) { Write-Host '       没在跑，正在启动 hexo server...'; $n=(Get-Command node.exe).Source; Start-Process $n -ArgumentList 'node_modules\hexo\bin\hexo','server','--port','4000','--silent' -WindowStyle Hidden; Start-Sleep -Seconds 8 } else { Write-Host '       已经在跑' }"
echo.

echo [2/2] 建立隧道，下面出现的 https 地址就是手机要打开的那个
echo        （第一次会看到 Pinggy 的安全提示页，点 Enter site 即可）
echo        （这个窗口不要关，关了地址就失效）
echo.
"%USERPROFILE%\Tools\PortableGit\usr\bin\ssh.exe" -p 443 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ServerAliveInterval=20 -o ExitOnForwardFailure=yes -R0:localhost:4000 a.pinggy.io

echo.
echo 隧道已断开。重新双击本文件就能拿到一个新地址。
pause