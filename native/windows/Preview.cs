// SPDX-License-Identifier: GPL-3.0-or-later
// The preview build pairs this entry point with a temporary copy of the installer UI.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed partial class Installer {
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
    // Find the highest contrast row. Windows blends adjacent pixels at fractional scales.
    int Divider(Bitmap frame,BoundsRect bounds) {
        int x=frame.Width/2;
        int top=Physical(0,ScaleX(363)).Y-bounds.top;
        int bottom=Physical(0,ScaleX(379)).Y-bounds.top;
        int best=0, row=-1;
        for(int y=top;y<=bottom;y++) {
            int contrast=Math.Abs(frame.GetPixel(x,y).R-Paper.R);
            if(contrast>best) {best=contrast;row=y;}
        }
        if(best<8) throw new InvalidOperationException("The action divider did not render.");
        return row-(Physical(0,0).Y-bounds.top);
    }
    void SavePreview(string name,int scale) {
        using(var frame=WindowPreview.Capture(this)) {
            const int extendedFrameBounds=9;
            BoundsRect bounds;
            Marshal.ThrowExceptionForHR(DwmGetWindowAttribute(Handle,extendedFrameBounds,out bounds,16));
            var sample=Physical(start.Left+start.Height/2,start.Top+start.Height/2);
            var button=frame.GetPixel(sample.X-bounds.left,sample.Y-bounds.top);
            if(button.ToArgb()!=Indigo.ToArgb()) throw new InvalidOperationException("The primary button did not render.");
            int row=Divider(frame,bounds);
            Console.WriteLine("{0} {1} {2} {3} {4} {5} {6} {7}",name,scale,row,bounds.right-bounds.left,bounds.bottom-bounds.top,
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
            f.Location=Offscreen(display,new Size(f.Width,2*f.Height));
            f.Show();
            f.discord.Items.Add(Path.Combine(Local,"Discord"));
            f.discord.SelectedIndex=0;
            f.log.Text="SWPLAN|update|Equicord|Equicord|1.1.5||detected";
            f.ShowPlan();
            f.Changed();
            if(!Screen.FromControl(f).Equals(display)) throw new InvalidOperationException("Preview landed on another display.");
            // Keep the packaged installer's DPI awareness and measure the actual window scale.
            var width=f.Physical(f.ClientSize.Width-1,0).X-f.Physical(0,0).X+1;
            int scale=(int)Math.Round(width*100.0/710);
            f.SavePreview("update-"+theme,scale);
            f.logFile=Path.Combine(Local,"sample.log");
            File.WriteAllText(f.logFile,"Connection verification failed.");
            // Expanding a visible form normally brings it back into the work area.
            f.Hide();
            f.Finished(21);
            f.Show();
            f.SavePreview("repair-"+theme,scale);
            f.Hide();
            f.ShowDetails(false);
            f.Show();
            f.SavePreview("collapsed-"+theme,scale);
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
