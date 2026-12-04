@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js no esta instalado. Instala Node.js LTS desde https://nodejs.org/
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo No se encontro npm. Reinstala Node.js LTS y vuelve a intentarlo.
  pause
  exit /b 1
)
echo Comprobando dependencias del estudio...
node -e "for (const p of ['remotion','@remotion/cli','@remotion/bundler','@remotion/renderer','@remotion/three','three']) require.resolve(p)" >nul 2>nul
if errorlevel 1 (
  echo Faltan dependencias o la instalacion anterior quedo incompleta.
  echo Instalando o reparando paquetes. Se necesita conexion a internet...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo No se pudieron instalar las dependencias. Comprueba tu conexion a internet.
    pause
    exit /b 1
  )
)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:4173"
call npm start
pause
