param(
    [Parameter(Mandatory = $true)]
    [string]$TargetPath
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $TargetPath)) {
    Write-Error "目标文件不存在: $TargetPath"
    exit 1
}

$exePath = $TargetPath
if ($TargetPath -match '\.lnk$') {
    try {
        $wsh = New-Object -ComObject WScript.Shell
        $shortcut = $wsh.CreateShortcut($TargetPath)
        if ($shortcut.TargetPath) {
            $exePath = $shortcut.TargetPath
        }
    }
    catch {
        # Fallback to launching the .lnk directly below.
    }
}

$procName = [System.IO.Path]::GetFileNameWithoutExtension($exePath)
$procs = @()
if ($procName) {
    $procs = @(Get-Process -Name $procName -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
}

if ($procs.Count -gt 0) {
    if (-not ("PsQtWin32" -as [type])) {
        Add-Type @"
using System;
using System.Runtime.InteropServices;
public class PsQtWin32 {
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
    }
    $hwnd = $procs[0].MainWindowHandle
    if ([PsQtWin32]::IsIconic($hwnd)) {
        [PsQtWin32]::ShowWindowAsync($hwnd, 9) | Out-Null
    }
    [PsQtWin32]::SetForegroundWindow($hwnd) | Out-Null
    Write-Output "ACTIVATED"
}
else {
    Start-Process -FilePath $TargetPath
    Write-Output "LAUNCHED"
}
