// Test only. Read the compositor's painted edges independently of Electron.
using System;
using System.Drawing;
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
    static extern bool BitBlt(IntPtr dest, int x, int y, int width, int height, IntPtr source,
        int sourceX, int sourceY, uint op);

    [DllImport("user32.dll")]
    static extern IntPtr WindowFromPoint(Point point);

    [DllImport("user32.dll")]
    static extern IntPtr GetAncestor(IntPtr window, uint flag);

    [DllImport("dwmapi.dll")]
    static extern int DwmFlush();

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect bounds, int size);

    static void Main(string[] args)
    {
        const int ExtendedFrameBounds = 9;
        SetProcessDpiAwarenessContext(new IntPtr(-4)); // Per-monitor v2
        if (args.Length == 2 && args[0] == "work")
        {
            // Electron's rounded DIP work area can extend beyond the monitor.
            var area = System.Windows.Forms.Screen.FromHandle(new IntPtr(long.Parse(args[1]))).WorkingArea;
            Console.WriteLine("{0} {1} {2} {3}", area.X, area.Y, area.Width, area.Height);
            return;
        }
        if (args.Length == 4 && args[0] == "front")
        {
            var point = new Point(int.Parse(args[1]), int.Parse(args[2]));
            var owner = new IntPtr(long.Parse(args[3]));
            Console.WriteLine(GetAncestor(WindowFromPoint(point), 2) == owner ? "fixture" : "obscured");
            return;
        }
        // Only report whether our magenta test backdrop is visible.
        if (args.Length == 3 && args[0] == "seam")
        {
            int x = int.Parse(args[1]), y = int.Parse(args[2]), gap = 0;
            // Read one compositor frame, including layered windows. Never
            // persist the strip, capture other regions or return pixel data.
            Marshal.ThrowExceptionForHR(DwmFlush());
            using (var strip = new Bitmap(33, 1))
            {
                using (var graphics = Graphics.FromImage(strip))
                {
                    var dst = graphics.GetHdc();
                    var src = GetDC(IntPtr.Zero);
                    try
                    {
                        const uint SrcCopy = 0x00CC0020, CaptureBlt = 0x40000000;
                        if (src == IntPtr.Zero || !BitBlt(dst, 0, 0, 33, 1, src, x - 16, y, SrcCopy | CaptureBlt))
                            throw new InvalidOperationException("Unable to sample the test strip");
                    }
                    finally
                    {
                        ReleaseDC(IntPtr.Zero, src);
                        graphics.ReleaseHdc(dst);
                    }
                }
                for (int i = 0; i < strip.Width; ++i)
                {
                    var c = strip.GetPixel(i, 0);
                    if (c.R > 90 && c.B > 90 && c.G < 50) ++gap;
                }
            }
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
