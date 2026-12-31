; Installs a small text editor
#define AppName "Quill"
#define AppVersion "2.4"

[Setup]
AppName={#AppName}
AppVersion={#AppVersion}
DefaultDirName={autopf}\{#AppName}
OutputBaseFilename=quill-{#AppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Files]
Source: "build\quill.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "docs\*"; DestDir: "{app}\docs"; Flags: recursesubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\quill.exe"

[Run]
Filename: "{app}\quill.exe"; Description: "Start now"; Flags: postinstall nowait

[Code]
function InitializeSetup(): Boolean;
begin
  Result := MsgBox('Ready to write something?', mbConfirmation, MB_YESNO) = IDYES;
end;
