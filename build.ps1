$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$fw = "$env:windir\Microsoft.NET\Framework64\v4.0.30319"
& "$fw\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 /r:"$fw\WPF\UIAutomationClient.dll" /r:"$fw\WPF\UIAutomationTypes.dll" /r:"$fw\WPF\WindowsBase.dll" /out:xQcify.exe App.cs FullRewrite.cs Scenes.cs VoiceData.cs
if ($LASTEXITCODE) { throw "Build failed" }
& "$fw\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 /out:xQcifyFollow.exe Follow.cs
if ($LASTEXITCODE) { throw "Watcher build failed" }
