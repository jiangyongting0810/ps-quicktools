param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("install", "uninstall")]
    [string]$Action
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$ExtensionFolderName = "PS_QuickTools"
$CepExtensionsRoot = Join-Path $env:APPDATA "Adobe\CEP\extensions"
$TargetDir = Join-Path $CepExtensionsRoot $ExtensionFolderName
$ManifestPath = Join-Path $ProjectRoot "CSXS\manifest.xml"

if (-not (Test-Path $ManifestPath)) {
    Write-Host "[错误] 未找到 CSXS\manifest.xml: $ManifestPath" -ForegroundColor Red
    exit 1
}

function Enable-CepDebugMode {
    $csxsVersions = @("CSXS.9", "CSXS.10", "CSXS.11", "CSXS.12")
    foreach ($ver in $csxsVersions) {
        $regPath = "HKCU:\Software\Adobe\$ver"
        if (-not (Test-Path $regPath)) {
            New-Item -Path $regPath -Force | Out-Null
        }
        Set-ItemProperty -Path $regPath -Name "PlayerDebugMode" -Value "1" -Type String
    }
}

function Build-NativeLauncher {
    $csSource = Join-Path $ProjectRoot "bin\LaunchApp.cs"
    $exeOut = Join-Path $ProjectRoot "bin\launch-app.exe"
    if (-not (Test-Path $csSource)) {
        return
    }

    $needBuild = (-not (Test-Path $exeOut)) -or ((Get-Item $csSource).LastWriteTimeUtc -gt (Get-Item $exeOut).LastWriteTimeUtc)
    if (-not $needBuild) {
        return
    }

    $cscCandidates = @(
        (Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"),
        (Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe")
    )
    foreach ($csc in $cscCandidates) {
        if (Test-Path $csc) {
            & $csc /nologo /optimize+ /target:exe "/out:$exeOut" "$csSource" | Out-Null
            break
        }
    }
}

if ($Action -eq "install") {
    Write-Host "正在安装「PS 常用工具箱」到 Photoshop 2022（无需启动 Creative Cloud）..." -ForegroundColor Cyan

    Build-NativeLauncher

    if (-not (Test-Path $CepExtensionsRoot)) {
        New-Item -ItemType Directory -Force -Path $CepExtensionsRoot | Out-Null
    }

    if (Test-Path $TargetDir) {
        Remove-Item -Path $TargetDir -Recurse -Force
    }

    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

    $copyFiles = @("index.html", "index.js", "styles.css")
    $copyDirs = @("CSXS", "jsx", "icons", "bin")

    foreach ($file in $copyFiles) {
        $srcFile = Join-Path $ProjectRoot $file
        if (Test-Path $srcFile) {
            Copy-Item -Path $srcFile -Destination (Join-Path $TargetDir $file) -Force
        }
    }

    foreach ($dir in $copyDirs) {
        $srcDir = Join-Path $ProjectRoot $dir
        if (Test-Path $srcDir) {
            Copy-Item -Path $srcDir -Destination (Join-Path $TargetDir $dir) -Recurse -Force
        }
    }

    Enable-CepDebugMode

    Write-Host ""
    Write-Host "[成功] 插件已安装完成！" -ForegroundColor Green
    Write-Host "安装位置：$TargetDir" -ForegroundColor Gray
    Write-Host "使用方式：打开（或重启）Photoshop 2022 -> 顶部菜单「窗口 -> 扩展（旧版）-> 常用工具箱」。" -ForegroundColor Yellow
    exit 0
}

if ($Action -eq "uninstall") {
    Write-Host "正在卸载「PS 常用工具箱」..." -ForegroundColor Cyan

    if (-not (Test-Path $TargetDir)) {
        Write-Host "[提示] 当前未检测到已安装的插件，无需卸载。" -ForegroundColor Yellow
        exit 0
    }

    Remove-Item -Path $TargetDir -Recurse -Force

    if (-not (Test-Path $TargetDir)) {
        Write-Host ""
        Write-Host "[成功] 插件已卸载干净！" -ForegroundColor Green
        Write-Host "如 Photoshop 2022 正在运行，重启后菜单项即会消失。" -ForegroundColor Gray
        exit 0
    }
    else {
        Write-Host "[失败] 无法删除目录：$TargetDir" -ForegroundColor Red
        exit 1
    }
}
