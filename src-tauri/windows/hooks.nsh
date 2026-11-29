; Installer hooks (bundle.windows.nsis.installerHooks in tauri.conf.json).
; The internal product name stays "Kyouchi" so updates install over existing copies (install folder and uninstall key
; are derived from it). What people see is renamed here: the Apps list entry and the Start menu / desktop shortcuts.

!macro KyochiRenameLnk FROM TO
  ${If} ${FileExists} "${FROM}"
    Delete "${TO}"
    Rename "${FROM}" "${TO}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "Kyōchi"
  !insertmacro KyochiRenameLnk "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$SMPROGRAMS\Kyōchi.lnk"
  !insertmacro KyochiRenameLnk "$DESKTOP\${PRODUCTNAME}.lnk" "$DESKTOP\Kyōchi.lnk"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    Delete "$SMPROGRAMS\Kyōchi.lnk"
    Delete "$DESKTOP\Kyōchi.lnk"
  ${EndIf}
!macroend