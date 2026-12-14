@echo off
rem KurguStudyo.exe dosyasini yeniden olusturur (kod degistiginde calistir).
setlocal
cd /d "%~dp0"
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
set RES=/resource:index.html,index.html /resource:app.ico,app.ico /resource:css\style.css,css/style.css
for %%f in (js\*.js) do call set RES=%%RES%% /resource:js\%%~nxf,js/%%~nxf
"%CSC%" /nologo /target:winexe /optimize+ /codepage:65001 /win32icon:app.ico /reference:System.Windows.Forms.dll %RES% /out:KurguStudyo.exe masaustu\Program.cs
if errorlevel 1 (
  echo Derleme basarisiz. Uygulama aciksa once kapat.
) else (
  echo KurguStudyo.exe hazir.
)
if /i not "%~1"=="/sessiz" pause
