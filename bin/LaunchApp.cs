using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;

internal static class Program
{
    private const int SW_RESTORE = 9;

    [DllImport("user32.dll")]
    private static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    private static string ResolveShortcutTarget(string lnkPath)
    {
        try
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return lnkPath;
            object shell = Activator.CreateInstance(shellType);
            object shortcut = shellType.InvokeMember(
                "CreateShortcut",
                BindingFlags.InvokeMethod,
                null,
                shell,
                new object[] { lnkPath }
            );
            if (shortcut == null) return lnkPath;
            object target = shortcut.GetType().InvokeMember(
                "TargetPath",
                BindingFlags.GetProperty,
                null,
                shortcut,
                null
            );
            string resolved = target as string;
            return !string.IsNullOrEmpty(resolved) ? resolved : lnkPath;
        }
        catch
        {
            return lnkPath;
        }
    }

    private static void ForceActivateWindow(IntPtr hWnd)
    {
        if (IsIconic(hWnd))
        {
            ShowWindowAsync(hWnd, SW_RESTORE);
        }

        if (SetForegroundWindow(hWnd) && GetForegroundWindow() == hWnd)
        {
            return;
        }

        IntPtr fgWnd = GetForegroundWindow();
        uint dummy1, dummy2;
        uint fgThread = fgWnd != IntPtr.Zero ? GetWindowThreadProcessId(fgWnd, out dummy1) : 0;
        uint targetThread = GetWindowThreadProcessId(hWnd, out dummy2);

        bool attached = false;
        try
        {
            if (fgThread != 0 && targetThread != 0 && fgThread != targetThread)
            {
                attached = AttachThreadInput(fgThread, targetThread, true);
            }
            BringWindowToTop(hWnd);
            SetForegroundWindow(hWnd);
        }
        finally
        {
            if (attached)
            {
                AttachThreadInput(fgThread, targetThread, false);
            }
        }
    }

    private static int Main(string[] args)
    {
        if (args == null || args.Length == 0 || string.IsNullOrWhiteSpace(args[0]))
        {
            Console.Error.WriteLine("缺少目标路径参数");
            return 1;
        }

        string targetPath = args[0];
        if (!File.Exists(targetPath))
        {
            Console.Error.WriteLine("目标文件不存在: " + targetPath);
            return 1;
        }

        try
        {
            string exePath = targetPath.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase)
                ? ResolveShortcutTarget(targetPath)
                : targetPath;

            string procName = Path.GetFileNameWithoutExtension(exePath);
            if (!string.IsNullOrEmpty(procName))
            {
                Process[] procs = Process.GetProcessesByName(procName);
                for (int i = 0; i < procs.Length; i++)
                {
                    IntPtr hWnd = procs[i].MainWindowHandle;
                    if (hWnd != IntPtr.Zero)
                    {
                        ForceActivateWindow(hWnd);
                        Console.Out.WriteLine("ACTIVATED");
                        return 0;
                    }
                }
            }

            ProcessStartInfo psi = new ProcessStartInfo(targetPath);
            psi.UseShellExecute = true;
            string workDir = Path.GetDirectoryName(exePath);
            if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir))
            {
                psi.WorkingDirectory = workDir;
            }
            Process.Start(psi);
            Console.Out.WriteLine("LAUNCHED");
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }
}
