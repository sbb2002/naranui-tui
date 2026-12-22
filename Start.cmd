@echo off
cd /d "%~dp0"
python naranui.py
if errorlevel 1 pause
