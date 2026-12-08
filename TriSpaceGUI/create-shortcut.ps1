# Creates a "TriSpace" shortcut on the Windows desktop.
# Targets the packaged app (dist\TriSpace-win32-x64\TriSpace.exe, built by "npm run package").
# Falls back to the development Electron if the app has not been packaged yet.
# Run:  npm run shortcut

$ErrorActionPreference = 'Stop'
$gui      = Split-Path -Parent $MyInvocation.MyCommand.Path
$packaged = Join-Path $gui 'dist\TriSpace-win32-x64\TriSpace.exe'
$devExe   = Join-Path $gui 'node_modules\electron\dist\electron.exe'
$icon     = Join-Path $gui 'icon.ico'

$desktop = [Environment]::GetFolderPath('Desktop')   # follows OneDrive desktop redirection
$lnkPath = Join-Path $desktop 'TriSpace.lnk'
$shell   = New-Object -ComObject WScript.Shell
$lnk     = $shell.CreateShortcut($lnkPath)

if (Test-Path $packaged) {
    $lnk.TargetPath       = $packaged
    $lnk.Arguments        = ''
    $lnk.WorkingDirectory = Split-Path -Parent $packaged
    $lnk.IconLocation     = "$packaged,0"
} elseif (Test-Path $devExe) {
    $lnk.TargetPath       = $devExe
    $lnk.Arguments        = "`"$gui`""
    $lnk.WorkingDirectory = $gui
    $lnk.IconLocation     = "$icon,0"
} else {
    Write-Error "Neither the packaged app nor Electron was found. Run 'npm install' and 'npm run package' in $gui."
    exit 1
}

$lnk.Description = 'TriSpace trigger pad GUI'
$lnk.Save()
Write-Host "Created $lnkPath -> $($lnk.TargetPath)"
