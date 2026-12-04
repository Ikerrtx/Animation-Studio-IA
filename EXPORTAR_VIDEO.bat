@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js no esta instalado. Instala Node.js LTS desde https://nodejs.org/
  pause
  exit /b 1
)
node -e "for (const p of ['remotion','@remotion/cli','@remotion/bundler','@remotion/renderer','@remotion/three','three']) require.resolve(p)" >nul 2>nul
if errorlevel 1 (
  echo Faltan dependencias. Intentando reparar la instalacion...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo No se pudieron instalar las dependencias. Comprueba tu conexion a internet.
    pause
    exit /b 1
  )
)
call npm run render
if errorlevel 1 (
  echo.
  echo El render con ANGLE no termino correctamente.
  echo Puedes intentar el backend de software con: npm run render:software
  pause
  exit /b 1
)
echo Video exportado en la carpeta out.
start "" "%~dp0out"
pause
