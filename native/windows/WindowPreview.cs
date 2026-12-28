// SPDX-License-Identifier: GPL-3.0-or-later
// Developer tool only. Capture this form's composited surface, never the desktop.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Windows.Forms;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;
using Windows.Graphics.Imaging;

static class WindowPreview {
    [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IGraphicsCaptureItemInterop {
        IntPtr CreateForWindow(IntPtr window, ref Guid iid);
    }
    [DllImport("d3d11.dll")]
    static extern int D3D11CreateDevice(IntPtr adapter, int driver, IntPtr software, uint flags, IntPtr levels,
        uint count, uint sdk, out IntPtr device, IntPtr level, IntPtr context);
    [DllImport("d3d11.dll")]
    static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, out IntPtr result);
    [DllImport("user32.dll")]
    static extern bool PrintWindow(IntPtr hwnd, IntPtr target, uint flags);

    // Windows Graphics Capture needs a WinRT wrapper around a BGRA-capable D3D11 device.
    static IDirect3DDevice Device() {
        const int hardware=1, warp=5, bgra=0x20, sdk=7;
        IntPtr dev, dxgi=IntPtr.Zero, wrapped=IntPtr.Zero;
        if(D3D11CreateDevice(IntPtr.Zero, hardware, IntPtr.Zero, bgra, IntPtr.Zero, 0, sdk, out dev, IntPtr.Zero, IntPtr.Zero)<0)
            Marshal.ThrowExceptionForHR(D3D11CreateDevice(IntPtr.Zero, warp, IntPtr.Zero, bgra, IntPtr.Zero, 0, sdk, out dev, IntPtr.Zero, IntPtr.Zero));
        try {
            var iid=new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C"); // IDXGIDevice
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(dev, ref iid, out dxgi));
            Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgi, out wrapped));
            return (IDirect3DDevice)Marshal.GetObjectForIUnknown(wrapped);
        } finally {
            if(wrapped!=IntPtr.Zero) Marshal.Release(wrapped);
            if(dxgi!=IntPtr.Zero) Marshal.Release(dxgi);
            Marshal.Release(dev);
        }
    }
    static GraphicsCaptureItem ForWindow(IntPtr handle) {
        var factory=(IGraphicsCaptureItemInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
        var iid=new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760"); // IGraphicsCaptureItem
        IntPtr raw=factory.CreateForWindow(handle,ref iid);
        try { return (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(raw); }
        finally { Marshal.Release(raw); }
    }
    static Bitmap ReadFrame(Direct3D11CaptureFrame frame) {
        var copy=SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface,BitmapAlphaMode.Premultiplied);
        using(var image=copy.AsTask().GetAwaiter().GetResult()) {
            var bytes=new byte[image.PixelWidth*image.PixelHeight*4];
            image.CopyToBuffer(bytes.AsBuffer());
            var result=new Bitmap(image.PixelWidth,image.PixelHeight,PixelFormat.Format32bppPArgb);
            try {
                var pixels=result.LockBits(new Rectangle(Point.Empty,result.Size),ImageLockMode.WriteOnly,result.PixelFormat);
                try { Marshal.Copy(bytes,0,pixels.Scan0,bytes.Length); }
                finally { result.UnlockBits(pixels); }
                return result;
            } catch { result.Dispose(); throw; }
        }
    }
    public static Bitmap Capture(Form form) {
        if(!GraphicsCaptureSession.IsSupported()) throw new NotSupportedException("Windows Graphics Capture is unavailable.");
        form.Refresh();
        Application.DoEvents();
        var item=ForWindow(form.Handle);
        using(var device=Device())
        using(var frames=Direct3D11CaptureFramePool.CreateFreeThreaded(device,DirectXPixelFormat.B8G8R8A8UIntNormalized,1,item.Size))
        using(var session=frames.CreateCaptureSession(item)) {
            session.IsCursorCaptureEnabled=false;
            // Paint the offscreen client and its child controls before requesting a frame.
            // Printing the entire HWND to a bitmap would also print invisible margins in black.
            using(var g=Graphics.FromHwnd(form.Handle)) {
                const uint clientOnly=1, fullContent=2;
                var dc=g.GetHdc();
                try {
                    if(!PrintWindow(form.Handle,dc,clientOnly|fullContent))
                        throw new InvalidOperationException("Could not paint the installer controls.");
                } finally { g.ReleaseHdc(dc); }
            }
            session.StartCapture();
            var time=Stopwatch.StartNew();
            while(time.ElapsedMilliseconds<3000) {
                Application.DoEvents();
                using(var frame=frames.TryGetNextFrame()) {
                    if(frame!=null) return ReadFrame(frame);
                }
                System.Threading.Thread.Sleep(10);
            }
            throw new TimeoutException("Windows did not deliver the installer preview.");
        }
    }
}
