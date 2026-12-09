@echo off
chcp 65001 >nul
title 把歌放进网站
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\import-music.ps1" %*