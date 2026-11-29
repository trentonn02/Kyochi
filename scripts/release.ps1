# Publish a new version of the Kyochi desktop app.
#
#   .\scripts\release.ps1 -Version 1.3.0 -Notes "What changed (shown in the app's update dialog)"
#
# 1. sets the version in package.json, src-tauri/tauri.conf.json and src-tauri/Cargo.toml
# 2. builds the signed installer (update key: %USERPROFILE%\.kyouchi-keys\kyouchi-updater.key)
# 3. writes latest.json (the manifest installed apps check)
# 4. commits, tags v<version>, pushes
# 5. creates the GitHub release with the installer, its signature and latest.json
# Installed apps then see the update via Settings -> Updates (or the notice at startup).
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [string]$Notes = "",
  [string]$NotesFile = ""
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$env:Path = "$root\tools\node;$root\tools\git\cmd;$root\tools\gh\bin;$env:USERPROFILE\.cargo\bin;$env:Path"
$repo = 'trentonn02/Kyochi'
$utf8 = New-Object System.Text.UTF8Encoding $false
$appName = 'Ky' + [char]0x14D + 'chi'   # display name (this file stays ASCII)

if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must look like 1.2.3 (got '$Version')" }
$tag = "v$Version"
if ($NotesFile) { $Notes = [IO.File]::ReadAllText((Resolve-Path $NotesFile), $utf8).Trim() }
if (-not $Notes) { $Notes = "$appName $Version" }

# --- preconditions ---
$key = "$env:USERPROFILE\.kyouchi-keys\kyouchi-updater.key"
if (-not (Test-Path $key)) { throw "Update signing key not found: $key" }
& gh auth status *> $null
if ($LASTEXITCODE -ne 0) { throw "GitHub CLI is not signed in. Run: .\tools\gh\bin\gh.exe auth login --web" }
if (& git tag --list $tag) { throw "Tag $tag already exists - pick a higher version" }
$dirty = & git status --porcelain
if ($dirty) { Write-Host "Uncommitted changes will be included in the release commit:" -ForegroundColor Yellow; $dirty | ForEach-Object { Write-Host "  $_" } }

# --- 1. version numbers ---
function Set-Text($path, $pattern, $replacement) {
  $t = [IO.File]::ReadAllText($path, $utf8)
  $n = [regex]::Replace($t, $pattern, $replacement, 1)
  if ($n -eq $t -and $t -notmatch [regex]::Escape($replacement)) { throw "Could not set version in $path" }
  [IO.File]::WriteAllText($path, $n, $utf8)
}
Set-Text "$root\package.json" '"version":\s*"[^"]*"' "`"version`": `"$Version`""
Set-Text "$root\src-tauri\tauri.conf.json" '"version":\s*"[^"]*"' "`"version`": `"$Version`""
Set-Text "$root\src-tauri\Cargo.toml" '(?m)^version\s*=\s*"[^"]*"' "version = `"$Version`""
Write-Host "Version set to $Version" -ForegroundColor Cyan

# --- 2. signed build ---
$env:TAURI_SIGNING_PRIVATE_KEY = [IO.File]::ReadAllText($key).Trim()
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
npx tauri build
if ($LASTEXITCODE -ne 0) { throw "Build failed" }
$bundle = "$root\src-tauri\target\release\bundle\nsis"
# the build names the installer after the internal product name (kept as Kyouchi so updates install over the
# existing copy); it is published as Kyochi_<version>_x64-setup.exe (the signature covers the content, not the name)
$built = Join-Path $bundle "Kyouchi_${Version}_x64-setup.exe"
if (-not (Test-Path $built) -or -not (Test-Path "$built.sig")) { throw "Installer or signature missing in $bundle" }
$setupName = "Kyochi_${Version}_x64-setup.exe"
$setup = Join-Path $bundle $setupName
$sig = "$setup.sig"
Copy-Item $built $setup -Force
Copy-Item "$built.sig" $sig -Force

# --- 3. update manifest ---
$manifest = [ordered]@{
  version   = $Version
  notes     = $Notes
  pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    'windows-x86_64' = [ordered]@{
      signature = [IO.File]::ReadAllText($sig).Trim()
      url       = "https://github.com/$repo/releases/download/$tag/$setupName"
    }
  }
}
$latest = Join-Path $bundle 'latest.json'
[IO.File]::WriteAllText($latest, ($manifest | ConvertTo-Json -Depth 5), $utf8)

# --- 4. commit + tag + push ---
git add -A
git commit -q -m "Release $tag"
git tag -a $tag -m "$appName $Version"
git push -q
git push -q origin $tag

# --- 5. GitHub release ---
$notesFile = Join-Path $env:TEMP "kyochi-notes-$Version.md"
[IO.File]::WriteAllText($notesFile, $Notes, $utf8)
gh release create $tag $setup $sig $latest --repo $repo --title "$appName $Version" --notes-file $notesFile --latest
if ($LASTEXITCODE -ne 0) { throw "Creating the GitHub release failed" }
Remove-Item $notesFile -ErrorAction SilentlyContinue

# keep only the newest installer in the project folder (all versions stay on GitHub Releases)
Get-ChildItem $root -Filter 'Ky*chi_*_x64-setup.exe' | Where-Object { $_.Name -ne $setupName } | Remove-Item -Force -ErrorAction SilentlyContinue
Copy-Item $setup $root -Force
Write-Host ""
Write-Host "Released Kyochi $Version" -ForegroundColor Green
Write-Host "  https://github.com/$repo/releases/tag/$tag"
Write-Host "  Installer copy: $root\$setupName"
