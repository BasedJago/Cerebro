@echo off
setlocal
cd /d "%~dp0"
py -3 -m venv .venv
if errorlevel 1 goto :erro
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
if errorlevel 1 goto :erro
pip install -r requirements.txt
if errorlevel 1 goto :erro
python -m PyInstaller --noconfirm --clean --onefile --windowed --name Cerebro --icon icon.ico --add-data "frontend;frontend" --collect-data markdown_it --copy-metadata markdown-it-py main.py
if errorlevel 1 goto :erro
echo Executavel criado em dist\Cerebro.exe
pause
exit /b 0
:erro
echo Falha ao preparar ou empacotar o Cerebro. Consulte a mensagem acima.
pause
exit /b 1
