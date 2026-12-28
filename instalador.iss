#define AppName "Cérebro"
#define AppVersion "1.0.0"
#define AppExe "Cerebro.exe"
[Setup]
AppId={{11A6AE4B-235E-4B91-8DAB-75E7C6C41E15}
AppName={#AppName}
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\Cerebro
DefaultGroupName={#AppName}
OutputDir=dist
OutputBaseFilename=Cerebro-Setup
ArchitecturesInstallIn64BitMode=x64
PrivilegesRequired=lowest
UninstallDisplayIcon={app}\{#AppExe}
SetupIconFile=icon.ico
[Files]
Source: "dist\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon
[Tasks]
Name: "desktopicon"; Description: "Criar ícone na área de trabalho"; Flags: unchecked
[Run]
Filename: "{app}\{#AppExe}"; Description: "Abrir Cérebro"; Flags: postinstall nowait skipifsilent
