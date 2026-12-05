/*
 * Uninstall hook of the Skribly Agent NSIS installer, included through nsis.include in electron-builder.yml.
 * On a real uninstall, not the silent one an update runs, it removes what the app and the installer wrote outside the
 * install folder: the `skribly` and `skryba` command shims of Settings, "Install the skribly command", in
 * %LOCALAPPDATA%\Skribly\bin and the former %LOCALAPPDATA%\Skryba\bin (each folder only when it is left empty), the
 * update cache %LOCALAPPDATA%\skribly-agent-updater (and the former skryba-agent-workflow-updater), which holds a copy
 * of the installer for smaller updates, and the skribly:// and skryba:// link handlers the app registers for the
 * current user. The data folder in %APPDATA% stays on purpose.
 */
!macro customUnInstall
  ${ifNot} ${isUpdated}
    Push $0
    ReadEnvStr $0 LOCALAPPDATA
    ${if} $0 != ""
      Delete "$0\Skribly\bin\skribly.cmd"
      RMDir "$0\Skribly\bin"
      RMDir "$0\Skribly"
      Delete "$0\Skryba\bin\skribly.cmd"
      Delete "$0\Skryba\bin\skryba.cmd"
      RMDir "$0\Skryba\bin"
      RMDir "$0\Skryba"
      RMDir /r "$0\skribly-agent-updater"
      RMDir /r "$0\skryba-agent-workflow-updater"
    ${endIf}
    Pop $0
    DeleteRegKey HKCU "Software\Classes\skribly"
    DeleteRegKey HKCU "Software\Classes\skryba"
  ${endIf}
!macroend
