; Links that begin with tiddlydesktop: open in this program, see src/scheme.js. electron-builder knows how to say that for Linux and macOS, but not for this installer.
!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\tiddlydesktop" "" "URL:tiddlydesktop"
  WriteRegStr SHELL_CONTEXT "Software\Classes\tiddlydesktop" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\tiddlydesktop\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

; Unless another program has them by now
!macro customUnInstall
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\tiddlydesktop\shell\open\command" ""
  ${if} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
    DeleteRegKey SHELL_CONTEXT "Software\Classes\tiddlydesktop"
  ${endif}
!macroend
