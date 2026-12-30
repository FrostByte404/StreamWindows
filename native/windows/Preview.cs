// SPDX-License-Identifier: GPL-3.0-or-later
// The preview build pairs this entry point with a temporary copy of the installer UI.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed partial class Installer {
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window,int flags);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int type,out uint x,out uint y);
    [DllImport("user32.dll")] static extern bool LogicalToPhysicalPointForPerMonitorDPI(IntPtr window,ref Point point);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out BoundsRect value,int bytes);
    [StructLayout(LayoutKind.Sequential)] struct BoundsRect { public int left,top,right,bottom; }
    protected override bool ShowWithoutActivation { get { return true; } }
    static int previewLight;

    Point Physical(int x,int y) {
        var p=PointToScreen(new Point(x,y));
        if(!LogicalToPhysicalPointForPerMonitorDPI(Handle,ref p))
            throw new InvalidOperationException("Could not locate the preview on its display.");
        return p;
    }
    static Point Offscreen(Screen target,Size size) {
        var desktop=SystemInformation.VirtualScreen;
        var area=target.Bounds;
        int x=area.Left+(area.Width-size.Width)/2, y=area.Top+(area.Height-size.Height)/2;
        foreach(var p in new []{new Point(x,desktop.Top-size.Height-20),new Point(x,desktop.Bottom+20),
                new Point(desktop.Left-size.Width-20,y),new Point(desktop.Right+20,y)}) {
            if(Screen.FromRectangle(new Rectangle(p,size)).Equals(target)) return p;
        }
        throw new InvalidOperationException("No offscreen position available for this display.");
    }
    // A natively painted rule occupies a single physical row, even at fractional DPI.
    int Divider(Bitmap frame,BoundsRect bounds) {
        int x=frame.Width/2;
        int top=Physical(0,ScaleX(363)).Y-bounds.top;
        int bottom=Physical(0,ScaleX(379)).Y-bounds.top;
        int row=-1;
        for(int y=top;y<=bottom;y++) {
            int pixel=frame.GetPixel(x,y).ToArgb();
            if(pixel==Paper.ToArgb()) continue;
            if(row!=-1 || pixel!=Rule.ToArgb()) throw new InvalidOperationException("The action divider is stretched.");
            row=y;
        }
        if(row<0) throw new InvalidOperationException("The action divider did not render.");
        return row-(Physical(0,0).Y-bounds.top);
    }
    void SavePreview(string name,int monitorDpi) {
        int scale=(int)Math.Round(monitorDpi*100.0/96);
        if(dpi!=monitorDpi || GetDpiForWindow(Handle)!=monitorDpi)
            throw new InvalidOperationException(String.Format("Display {0} DPI, window {1} DPI, layout {2} DPI.",monitorDpi,GetDpiForWindow(Handle),dpi));
        int expectedHeight=expanded ? logFrame.Bottom+ScaleX(28) : ScaleX(439);
        if(ClientSize.Height!=expectedHeight)
            throw new InvalidOperationException(String.Format("Expected {0} client rows, got {1}.",expectedHeight,ClientSize.Height));
        using(var frame=WindowPreview.Capture(this)) {
            const int extendedFrameBounds=9;
            BoundsRect bounds;
            Marshal.ThrowExceptionForHR(DwmGetWindowAttribute(Handle,extendedFrameBounds,out bounds,16));
            var sample=Physical(start.Left+start.Height/2,start.Top+start.Height/2);
            var button=frame.GetPixel(sample.X-bounds.left,sample.Y-bounds.top);
            if(button.ToArgb()!=Indigo.ToArgb()) throw new InvalidOperationException("The primary button did not render.");
            int row=Divider(frame,bounds);
            int physicalWidth=Physical(ClientSize.Width-1,0).X-Physical(0,0).X+1;
            Console.WriteLine("{0} {1} {2} {3} {4} {5} {6} {7} {8} {9} {10}",name,monitorDpi,ClientSize.Width,physicalWidth,
                status.Font.Size,row,bounds.right-bounds.left,bounds.bottom-bounds.top,
                (uint)frame.GetPixel(0,frame.Height/2).ToArgb(),(uint)frame.GetPixel(frame.Width-1,frame.Height/2).ToArgb(),
                (uint)frame.GetPixel(frame.Width/2,frame.Height-1).ToArgb());
            frame.Save(Path.Combine(Local,name+"-"+scale+".png"),ImageFormat.Png);
        }
    }
    static void Render(Screen display,string theme) {
        using(var icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath))
        using(var f=new Installer(false)) {
            f.Icon=icon;
            f.ShowInTaskbar=false;
            f.StartPosition=FormStartPosition.Manual;
            // Create the HWND on the requested monitor while it is still hidden.
            // A window created outside the desktop can inherit the primary DPI.
            var area=display.Bounds;
            f.Location=new Point(area.Left+(area.Width-f.Width)/2,area.Top+(area.Height-f.Height)/2);
            var handle=f.Handle;
            f.Location=Offscreen(display,new Size(f.Width,2*f.Height));
            f.Show();
            f.discord.Items.Add(Path.Combine(Local,"Discord"));
            f.discord.SelectedIndex=0;
            f.log.Text="SWPLAN|update|Equicord|Equicord|1.2.12-stable||detected";
            f.ShowPlan();
            f.Changed();
            if(!Screen.FromControl(f).Equals(display)) throw new InvalidOperationException("Preview landed on another display.");
            uint dx,dy;
            Marshal.ThrowExceptionForHR(GetDpiForMonitor(MonitorFromWindow(f.Handle,2),0,out dx,out dy));
            f.SavePreview("update-"+theme,(int)dx);
            f.logFile=Path.Combine(Local,"sample.log");
            File.WriteAllText(f.logFile,"Connection verification failed.");
            // Expanding a visible form normally brings it back into the work area.
            f.Hide();
            f.Finished(21);
            f.Show();
            f.SavePreview("repair-"+theme,(int)dx);
            f.Hide();
            f.ShowDetails(false);
            f.Show();
            f.SavePreview("collapsed-"+theme,(int)dx);
        }
    }
    [STAThread] static void Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if(Local!=Application.StartupPath) throw new InvalidOperationException("The preview needs an isolated data folder.");
        var source=Directory.CreateDirectory(Path.Combine(Home,"clients","Equicord"));
        File.WriteAllText(Path.Combine(source.FullName,"package.json"),"{}");
        foreach(var display in args.Length==0 ? new[]{Screen.PrimaryScreen} : Screen.AllScreens) {
            previewLight=1;
            Render(display,"light");
            previewLight=0;
            Render(display,"dark");
        }
    }
}
