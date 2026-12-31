!include "MUI2.nsh"

Name "Paper Boat"
OutFile "PaperBoat-Setup.exe"
InstallDir "$PROGRAMFILES64\Paper Boat"
RequestExecutionLevel admin
SetCompressor /SOLID lzma

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"

Section "Paper Boat" SecMain
  SetOutPath "$INSTDIR"
  File "build\boat.exe"
  File /r "build\assets"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Paper Boat.lnk" "$INSTDIR\boat.exe"
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Paper Boat.lnk"
  RMDir /r "$INSTDIR"
SectionEnd
