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
$running = @(Get-Process -Name "GlassDock" -ErrorAction SilentlyContinue)
if ($running.Count -gt 0) {
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    try { $running | Wait-Process -Timeout 5 -ErrorAction SilentlyContinue } catch {}
    Start-Sleep -Milliseconds 350
}

if (Test-Path -LiteralPath $ReleaseDir) {
    $cleaned = $false
    for ($attempt = 1; $attempt -le 4; $attempt++) {
        try {
            Get-ChildItem -LiteralPath $ReleaseDir -Force | Where-Object { $_.Name -notin @("data", "portable.flag") } | Remove-Item -Recurse -Force
            $cleaned = $true
            break
        } catch {
            Start-Sleep -Milliseconds 400
        }
    }
    if (-not $cleaned) {
        Write-Warning "部分旧文件仍被占用，将尝试覆盖发布..."
    }
}

dotnet publish (Join-Path $HostDir "GlassDock.csproj") -c Release -r win-x64 --self-contained false -o $ReleaseDir
if ($LASTEXITCODE -ne 0) { throw "宿主发布失败" }

Write-Host "==> 3/3 正在整合前端资源到便携目录..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $WebOutDir | Out-Null
Get-ChildItem -LiteralPath (Join-Path $UiDir "dist") -Force | Copy-Item -Destination $WebOutDir -Recurse -Force

Write-Host ""
Write-Host "打包完成！可直接双击根目录的 Launch-GlassDock.bat 启动，或运行：" -ForegroundColor Green
Write-Host (Join-Path $ReleaseDir "GlassDock.exe") -ForegroundColor Yellow