# Run the desktop (Tauri) app in development mode: live-reloads on source changes.
# Uses the portable Node in tools\node and Rust from %USERPROFILE%\.cargo\bin.
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$env:Path = "$root\tools\node;$root\tools\git\cmd;$env:USERPROFILE\.cargo\bin;$env:Path"
npx tauri dev
