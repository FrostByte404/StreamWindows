// Test only. Read the compositor's painted edges independently of Electron.
using System;
using System.Runtime.InteropServices;

static class FrameBounds
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left, top, right, bottom; }

    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr context);

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect bounds, int size);

    static void Main(string[] args)
    {
        const int ExtendedFrameBounds = 9;
        SetProcessDpiAwarenessContext(new IntPtr(-4)); // Per-monitor v2
        Rect bounds;
        Marshal.ThrowExceptionForHR(DwmGetWindowAttribute(new IntPtr(long.Parse(args[0])),
            ExtendedFrameBounds, out bounds, Marshal.SizeOf(typeof(Rect))));
        Console.WriteLine("{0} {1} {2} {3}", bounds.left, bounds.top,
            bounds.right - bounds.left, bounds.bottom - bounds.top);
    }
}
