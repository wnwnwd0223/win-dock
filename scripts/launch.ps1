[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$ExePath = Join-Path $Root "release\GlassDock.exe"

if (-not (Test-Path -LiteralPath $ExePath)) {
    & (Join-Path $PSScriptRoot "build-release.ps1")
}

Start-Process -FilePath $ExePath -WorkingDirectory (Split-Path -Parent $ExePath)