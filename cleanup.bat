@echo off
chcp 65001 >nul
rem Одноразовая уборка: старые файлы библиотеки и перенесённый owntext.js. Лежит в корне C:\code\GreekGame.
cd /d "%~dp0"
echo Удаляю старые файлы:
call :deldir "tools\library\texts\demo"
call :deldir "tools\library\texts\newspapers"
call :delfile "library\books\demo.js"
call :delfile "library\books\newspapers.js"
call :delfile "library\owntext.js"
echo.
echo Готово. Теперь соберите Мариоса — каталог и словарь сайта пересоберутся тоже, уже без газеты и demo:
echo   tools\library\convert.bat eimai-o-marios
echo Сам cleanup.bat после этого можно удалить.
pause
exit /b

:deldir
if exist "%~1\" (
  rd /s /q "%~1"
  echo   удалено: %~1\
) else echo   уже нет: %~1\
exit /b

:delfile
if exist "%~1" (
  del /q "%~1"
  echo   удалено: %~1
) else echo   уже нет: %~1
exit /b
