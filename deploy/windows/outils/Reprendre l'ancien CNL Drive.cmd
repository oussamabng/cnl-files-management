@echo off
chcp 65001 >nul
rem Demande les droits d'administrateur, puis garde la fenêtre ouverte le temps de lire le résultat.
set "MOI=%~f0"
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath $env:MOI -Verb RunAs"
  exit /b
)
rem Une seule ligne : « Retirer CNL Drive » efface aussi ce fichier.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\scripts\outil.ps1" import-legacy & echo. & pause
