@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 100 Pra Cada + Truco

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist .env.local goto deps
echo.
echo Cole os dados do seu projeto Supabase (Project Settings ^> API^):
set /p URL=Project URL (https://xxxx.supabase.co): 
set /p KEY=anon public key: 
>.env.local echo VITE_SUPABASE_URL=%URL%
>>.env.local echo VITE_SUPABASE_ANON_KEY=%KEY%
echo Arquivo .env.local criado.

:deps
if exist node_modules goto run
echo Instalando dependencias (so na primeira vez^)...
call npm install
if errorlevel 1 goto fail

:run
echo.
echo Abrindo http://localhost:5173  (feche esta janela para parar o servidor^)
start "" http://localhost:5173
call npm run dev
goto end

:nonode
echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e rode este arquivo de novo.
start https://nodejs.org
goto end

:fail
echo Erro ao instalar. Copie a mensagem acima e envie para quem esta te ajudando.

:end
pause
