// SPDX-License-Identifier: GPL-3.0-or-later
// The preview build pairs this entry point with a temporary copy of the installer UI.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed partial class Installer {
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out BoundsRect value,int bytes);
    [StructLayout(LayoutKind.Sequential)] struct BoundsRect { public int left,top,right,bottom; }
    protected override bool ShowWithoutActivation { get { return true; } }
    static int previewLight;

    static void Render(string name) {
        using(var icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath))
        using(var f=new Installer(false)) {
            f.Icon=icon;
            f.ShowInTaskbar=false;
            f.StartPosition=FormStartPosition.Manual;
            f.Location=new Point(SystemInformation.VirtualScreen.Left-2*f.Width,0);
            f.Show();
            f.discord.Items.Add(Path.Combine(Local,"Discord"));
            f.discord.SelectedIndex=0;
            f.log.Text="SWPLAN|update|Equicord|Equicord|1.1.5||detected";
            f.ShowPlan();
            f.Changed();
            using(var frame=WindowPreview.Capture(f)) {
                const int extendedFrameBounds=9;
                BoundsRect bounds;
                Marshal.ThrowExceptionForHR(DwmGetWindowAttribute(f.Handle,extendedFrameBounds,out bounds,16));
                var origin=f.PointToScreen(Point.Empty);
                var button=frame.GetPixel(origin.X-bounds.left+f.start.Left+f.start.Height/2,
                    origin.Y-bounds.top+f.start.Top+f.start.Height/2);
                if(button.ToArgb()!=Indigo.ToArgb()) throw new InvalidOperationException("The update button did not render.");
                frame.Save(Path.Combine(Local,name+".png"),ImageFormat.Png);
                Console.WriteLine("{0} {1} {2} {3} {4} {5}",name,bounds.right-bounds.left,bounds.bottom-bounds.top,
                    (uint)frame.GetPixel(0,frame.Height/2).ToArgb(),(uint)frame.GetPixel(frame.Width-1,frame.Height/2).ToArgb(),
                    (uint)frame.GetPixel(frame.Width/2,frame.Height-1).ToArgb());
            }
        }
    }
    [STAThread] static void Main() {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if(Local!=Application.StartupPath) throw new InvalidOperationException("The preview needs an isolated data folder.");
        var source=Directory.CreateDirectory(Path.Combine(Home,"clients","Equicord"));
        File.WriteAllText(Path.Combine(source.FullName,"package.json"),"{}");
        previewLight=1;
        Render("update-light");
        previewLight=0;
        Render("update-dark");
    }
}
