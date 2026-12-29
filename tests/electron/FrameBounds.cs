// Test only. Read the compositor's painted edges independently of Electron.
using System;
using System.Runtime.InteropServices;

static class FrameBounds
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left, top, right, bottom; }

    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr context);

    [DllImport("user32.dll")]
    static extern IntPtr GetWindow(IntPtr window, uint command);

    [DllImport("user32.dll")]
    static extern IntPtr GetDC(IntPtr window);

    [DllImport("user32.dll")]
    static extern int ReleaseDC(IntPtr window, IntPtr dc);

    [DllImport("gdi32.dll")]
    static extern uint GetPixel(IntPtr dc, int x, int y);

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect bounds, int size);

    static void Main(string[] args)
    {
        const int ExtendedFrameBounds = 9;
        SetProcessDpiAwarenessContext(new IntPtr(-4)); // Per-monitor v2
        // Only report whether our magenta test backdrop is visible.
        if (args.Length == 3 && args[0] == "seam")
        {
            int x = int.Parse(args[1]), y = int.Parse(args[2]), gap = 0;
            var dc = GetDC(IntPtr.Zero);
            try
            {
                for (int dx = -16; dx <= 16; ++dx)
                {
                    var color = GetPixel(dc, x + dx, y);
                    if (color == uint.MaxValue) throw new InvalidOperationException("Unable to sample the test strip");
                    if ((color & 255) > 90 && (color >> 16 & 255) > 90 && (color >> 8 & 255) < 50) ++gap;
                }
            }
            finally { ReleaseDC(IntPtr.Zero, dc); }
            Console.WriteLine(gap);
            return;
        }
        if (args.Length == 2)
        {
            const uint Previous = 3;
            var upper = new IntPtr(long.Parse(args[0]));
            var cursor = new IntPtr(long.Parse(args[1]));
            for (int i = 0; i < 4096 && cursor != IntPtr.Zero; ++i)
            {
                cursor = GetWindow(cursor, Previous);
                if (cursor == upper) { Console.WriteLine("above"); return; }
            }
            Console.WriteLine("below");
            return;
        }
        Rect bounds;
        Marshal.ThrowExceptionForHR(DwmGetWindowAttribute(new IntPtr(long.Parse(args[0])),
            ExtendedFrameBounds, out bounds, Marshal.SizeOf(typeof(Rect))));
        Console.WriteLine("{0} {1} {2} {3}", bounds.left, bounds.top,
            bounds.right - bounds.left, bounds.bottom - bounds.top);
    }
}
