[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$UiDir = Join-Path $Root "ui"
$HostDir = Join-Path $Root "host"
$ReleaseDir = Join-Path $Root "release"
$WebOutDir = Join-Path $ReleaseDir "web"

Write-Host "==> 1/3 正在构建前端界面 (React + Vite)..." -ForegroundColor Cyan
Push-Location $UiDir
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
} finally {
    Pop-Location
}

Write-Host "==> 2/3 正在发布 Windows 原生宿主 (.NET 10)..." -ForegroundColor Cyan
Get-Process -Name "GlassDock" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 250

if (Test-Path $ReleaseDir) {
    Get-ChildItem -LiteralPath $ReleaseDir -Force | Where-Object { $_.Name -ne "data" } | Remove-Item -Recurse -Force
}

dotnet publish (Join-Path $HostDir "GlassDock.csproj") -c Release -r win-x64 --self-contained false -o $ReleaseDir
if ($LASTEXITCODE -ne 0) { throw "宿主发布失败" }

Write-Host "==> 3/3 正在整合前端资源到便携目录..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $WebOutDir | Out-Null
Copy-Item -Path (Join-Path $UiDir "dist\*") -Destination $WebOutDir -Recurse -Force

Write-Host ""
Write-Host "打包完成！可直接双击根目录的 Launch-GlassDock.bat 启动，或运行：" -ForegroundColor Green
Write-Host (Join-Path $ReleaseDir "GlassDock.exe") -ForegroundColor Yellow