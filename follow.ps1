param([switch]$Disable)
$ErrorActionPreference = 'Stop'
$path = Join-Path ([Environment]::GetFolderPath('Startup')) 'xQcify Follow.lnk'
$exe = Join-Path $PSScriptRoot 'xQcifyFollow.exe'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
if ((Test-Path -LiteralPath $path) -and ($link.TargetPath -ne $exe)) {
    throw 'A different installation owns the startup shortcut. Disable it from that folder first.'
}
if ($Disable) {
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    Write-Output 'Follow disabled. Exit xQcify from the tray if needed.'
    return
}
foreach ($file in @($exe, (Join-Path $PSScriptRoot 'xQcify.exe'))) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file" }
}
$link.TargetPath = $exe
$link.WorkingDirectory = $PSScriptRoot
$link.Save()
Start-Process -FilePath $exe -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
Write-Output 'Follow enabled for the current Windows user.'
