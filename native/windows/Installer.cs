// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Diagnostics;
using System.Text;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

[assembly: System.Reflection.AssemblyVersion("1.3.4.0")]
[assembly: System.Reflection.AssemblyProduct("StreamWindows Installer")]
[assembly: System.Reflection.AssemblyDescription("StreamWindows for Vencord and Equicord")]

sealed class Installer : Form
{
    static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Home = Path.Combine(Local, "StreamWindows");
    // Ship a single executable. Only unpack the fixed resources this build needs.
    static IEnumerable<string> Assets() {
        yield return "Setup.cmd";
        yield return "installer.mjs";
        yield return "native/worker.mjs";
        yield return "plugin-files.txt";
        using(var reader=new StreamReader(typeof(Installer).Assembly.GetManifestResourceStream("SW.plugin-files.txt"))) {
            string file;
            while((file=reader.ReadLine())!=null) {
                if(!System.Text.RegularExpressions.Regex.IsMatch(file,@"^[A-Za-z][A-Za-z0-9_-]*\.(tsx?|css)$"))
                    throw new InvalidDataException("Invalid plugin file manifest.");
                yield return "streamWindows/"+file;
            }
        }
    }
    static readonly string RuntimeDir = Path.Combine(Home, "runtime", Guid.NewGuid().ToString("N"));
    static void PrepareFiles() {
        var assembly=typeof(Installer).Assembly;
        foreach(string file in Assets()) {
            string dest=Path.Combine(RuntimeDir,file.Replace('/','\\'));
            Directory.CreateDirectory(Path.GetDirectoryName(dest));
            using(var src=assembly.GetManifestResourceStream("SW."+Path.GetFileName(file))) {
                if(src==null || src.Length==0) throw new InvalidDataException("Missing installer resource: "+file);
                using(var output=new FileStream(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                    src.CopyTo(output);
            }
        }
    }
    static void Cleanup() {
        try {
            if(Directory.Exists(RuntimeDir)) Directory.Delete(RuntimeDir,true);
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    static readonly string[] Modes = { "install", "link", "build", "remove", "rollback", "client", "restore" };
    const string RollbackVersion = "1.3.0";
    static readonly string[] Tasks = { "Install or update", "Repair connection", "Build only", "Remove plugin", "Restore " + RollbackVersion, "Update client", "Restore previous" };
    static readonly string[] Hints = {
        "Build from source. Connect Discord only if it isn't already using this build.",
        "Connect a verified existing build without reinstalling dependencies or rebuilding.",
        "Rebuild only this source. If Discord uses it, restart Discord afterward.",
        "Remove StreamWindows from this build. Other plugins and the client mod stay in place.",
        "Rebuild from a verified " + RollbackVersion + " backup. Requires an unchanged 1.3.4 installation.",
        "Build separately. Only StreamWindows " + RollbackVersion + " and the current release qualify for restore.",
        "Restore the last verified client with StreamWindows " + RollbackVersion + " or 1.3.4. Keep the replaced files."
    };
    // The native button and combo box still own focus, keyboard input and accessibility.
    // Only the closed surfaces are painted here. High Contrast uses the system controls.
    static bool dark;
    static bool Contrast { get { return SystemInformation.HighContrast; } }
    static Color Tone(int light,int night,Color system) {
        return Contrast ? system : Color.FromArgb(unchecked((int)0xff000000) | (dark?night:light));
    }
    static Color Paper { get { return Tone(0xf8f8fe,0x15161e,SystemColors.Window); } }
    static Color Surface { get { return Tone(0xffffff,0x20222d,SystemColors.Window); } }
    static Color Card { get { return Tone(0xf3f3fd,0x2c2f3e,SystemColors.Window); } }
    static Color Ink { get { return Tone(0x1b1d30,0xf6f6fb,SystemColors.WindowText); } }
    static Color Muted { get { return Tone(0x545970,0xb2b5c8,SystemColors.WindowText); } }
    static Color Rule { get { return Tone(0xd9dbea,0x363847,SystemColors.WindowText); } }
    static Color Indigo { get { return Tone(0x5747cc,0x6254df,SystemColors.Highlight); } }
    static Color Accent { get { return Tone(0x4d40b7,0xb7b3ff,SystemColors.HotTrack); } }
    static Color Soft { get { return Tone(0xeceaff,0x343153,SystemColors.Window); } }
    static Color Good { get { return Tone(0x087460,0x70e0be,SystemColors.WindowText); } }
    static Color Mint { get { return Tone(0xe0f6ef,0x183b38,SystemColors.Window); } }
    void Round(Graphics g,Rectangle r,int radius,Color fill,Color border) {
        int d=Math.Min(ScaleX(radius*2),Math.Min(r.Width,r.Height)-1);
        if(d<=0) return;
        using(var path=new GraphicsPath()) using(var brush=new SolidBrush(fill)) using(var pen=new Pen(border)) {
            path.AddArc(r.Left,r.Top,d,d,180,90);
            path.AddArc(r.Right-d-1,r.Top,d,d,270,90);
            path.AddArc(r.Right-d-1,r.Bottom-d-1,d,d,0,90);
            path.AddArc(r.Left,r.Bottom-d-1,d,d,90,90);
            path.CloseFigure();
            var old=g.SmoothingMode;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.FillPath(brush,path);
            if(border!=Color.Transparent) g.DrawPath(pen,path);
            g.SmoothingMode=old;
        }
    }
    const TextFormatFlags LineStyle=TextFormatFlags.SingleLine|TextFormatFlags.VerticalCenter|
        TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|TextFormatFlags.EndEllipsis;
    static int Measure(Graphics g,string text,Font font) {
        return TextRenderer.MeasureText(g,text,font,new Size(16000,1000),TextFormatFlags.NoPadding|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix).Width;
    }
    void IconLine(Graphics g,string name,int x,int y,Color color) {
        var state=g.Save();
        g.TranslateTransform(x,y);
        g.ScaleTransform(dpi/96f,dpi/96f);
        g.SmoothingMode=SmoothingMode.AntiAlias;
        using(var p=new Pen(color,1.65f) {StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}) {
            if(name=="display") {
                g.DrawRectangle(p,-7,-5,14,9);
                g.DrawLine(p,0,4,0,7); g.DrawLine(p,-4,7,4,7);
            } else if(name=="folder") {
                g.DrawPolygon(p,new[]{new Point(-7,-5),new Point(-2,-5),new Point(0,-3),new Point(7,-3),new Point(7,5),new Point(-7,5)});
                g.DrawLine(p,-7,-1,7,-1);
            } else if(name=="layers") {
                g.DrawPolygon(p,new[]{new Point(-7,-3),new Point(0,-7),new Point(7,-3),new Point(0,1)});
                for(int i=0;i<=3;i+=3) g.DrawLines(p,new[]{new Point(-7,i),new Point(0,i+4),new Point(7,i)});
            } else if(name=="refresh") {
                g.DrawArc(p,-5,-5,10,10,35,285);
                g.DrawLines(p,new []{new Point(5,-5),new Point(5,-1),new Point(1,-1)});
            } else if(name=="open") {
                g.DrawLines(p,new []{new Point(5,1),new Point(5,6),new Point(-5,6),new Point(-5,-5),new Point(0,-5)});
                g.DrawLines(p,new []{new Point(2,-6),new Point(6,-6),new Point(6,-2)});
                g.DrawLine(p,6,-6,-1,1);
            } else if(name=="check") {
                g.DrawLines(p,new []{new Point(-5,0),new Point(-2,3),new Point(5,-4)});
            } else if(name=="warning") {
                g.DrawPolygon(p,new []{new Point(0,-7),new Point(8,6),new Point(-8,6)});
                g.DrawLine(p,0,-2,0,1); g.DrawLine(p,0,3,0,3.3f);
            } else {
                if(name=="right") g.RotateTransform(-90);
                if(name=="up") g.RotateTransform(180);
                g.DrawLines(p,new []{new Point(-3,-1),new Point(0,2),new Point(3,-1)});
            }
        }
        g.Restore(state);
    }
    sealed class Command : Button {
        readonly Installer form;
        public Command(Installer form) { this.form=form; }
        public string Symbol="";
        public bool Primary,LeftAlign,Pending;
        protected override void OnPaint(PaintEventArgs e) {
            if(Contrast) {base.OnPaint(e);return;}
            var g=e.Graphics;
            bool hover=Enabled && ClientRectangle.Contains(PointToClient(MousePosition));
            g.Clear(BackColor);
            if(Primary) form.Round(g,ClientRectangle,9,hover?Color.FromArgb(80,66,194):Indigo,Color.Transparent);
            else if(Pending) form.Round(g,ClientRectangle,6,Surface,Rule);
            else if(hover) form.Round(g,ClientRectangle,5,Soft,Color.Transparent);
            int offset=Symbol==""?0:form.ScaleX(20);
            int x=LeftAlign?0:(Width-Measure(g,Text,Font)-offset)/2;
            var ink=Enabled?ForeColor:Muted;
            if(Symbol!="") form.IconLine(g,Symbol,Symbol=="open"?Width-x-offset/2:x+offset/2,Height/2,ink);
            if(Symbol!="open") x+=offset;
            TextRenderer.DrawText(g,Text,Font,new Rectangle(x,0,Width-x,Height),ink,LineStyle);
            if(Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-4,-4),ink,Primary?Indigo:BackColor);
        }
    }
    sealed class Picker : ComboBox {
        readonly Installer form;
        public Picker(Installer form) {
            this.form=form;
            if(Contrast) return;
            DrawMode=DrawMode.OwnerDrawFixed;
            FlatStyle=FlatStyle.Flat;
            SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);
        }
        protected override void OnPaint(PaintEventArgs e) {
            if(Contrast) { base.OnPaint(e);return; }
            var g=e.Graphics;
            g.Clear(Surface);
            form.Round(g,ClientRectangle,5,Card,Focused || DroppedDown ? Accent : Rule);
            int pad=form.ScaleX(11);
            TextRenderer.DrawText(g,GetItemText(SelectedItem),Font,new Rectangle(pad,0,Width-4*pad,Height),Ink,LineStyle);
            form.IconLine(g,"down",Width-form.ScaleX(17),Height/2,Ink);
        }
        protected override void OnDrawItem(DrawItemEventArgs e) {
            if(e.Index<0) return;
            e.DrawBackground();
            var r=Rectangle.Inflate(e.Bounds,-form.ScaleX(8),0);
            TextRenderer.DrawText(e.Graphics,GetItemText(Items[e.Index]),Font,r,e.ForeColor,LineStyle);
            e.DrawFocusRectangle();
        }
        protected override void OnSelectedIndexChanged(EventArgs e) {base.OnSelectedIndexChanged(e);Invalidate();}
        protected override void OnGotFocus(EventArgs e) {base.OnGotFocus(e);Invalidate();}
        protected override void OnLostFocus(EventArgs e) {base.OnLostFocus(e);Invalidate();}
        protected override void OnDropDownClosed(EventArgs e) {base.OnDropDownClosed(e);Invalidate();}
    }
    sealed class ValueLine : Label {
        readonly Installer form;
        public ValueLine(Installer form) { this.form=form; }
        public string Note="",Badge="";
        bool good;
        public void Set(string value,string note="",string badge="",bool success=false) {
            Text=value; Note=note; Badge=badge; good=success;
            AccessibleName=(value+" "+note+" "+badge).Trim();
            Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e) {
            var g=e.Graphics;
            int gap=form.ScaleX(8), x=0;
            string extra=Badge!=""?Badge:Note;
            Font small=form.DisplayFont(Badge!=""?form.chipFont:form.noteFont);
            int w=extra==""?0:Measure(g,extra,small)+(Badge!=""?gap*2:0);
            if(Text!="") {
                int available=Width-(w>0?w+gap:0);
                TextRenderer.DrawText(g,Text,Font,new Rectangle(0,0,available,Height),Ink,LineStyle);
                x=Math.Min(available,Measure(g,Text,Font))+gap;
            }
            if(w==0) return;
            int h=form.ScaleX(22);
            var box=new Rectangle(x,(Height-h)/2,w,h);
            if(Badge!="") {
                form.Round(g,box,5,good?Mint:Soft,Color.Transparent);
                box.Inflate(-gap,0);
            }
            TextRenderer.DrawText(g,extra,small,box,Badge==""?Muted:good?Good:Accent,LineStyle);
        }
    }

    readonly ComboBox mod, task, source, discord;
    readonly Label status, advice, clientKey, mark, pathLabel;
    readonly ValueLine detected, clientValue;
    readonly Label[] keys=new Label[3];
    readonly ValueLine[] values=new ValueLine[3];
    readonly TextBox log;
    readonly Label history;
    bool logIncomplete,permissionHelp;
    readonly Command start, working, locate, choose, rescan, details, openLog, git, showApp, showSource, copySource, reveal, updates, scanResult;
    readonly ToolTip paths=new ToolTip();
    readonly PictureBox logo;
    readonly Font bodyFont=new Font("Segoe UI",10.5f);
    readonly Font adviceFont=new Font("Segoe UI",11.25f);
    readonly Font logFont=new Font("Consolas",9.75f);
    readonly Font headline=new Font("Segoe UI",18.75f,FontStyle.Bold);
    readonly Font brand=new Font("Segoe UI",15.75f,FontStyle.Bold);
    readonly Font valueFont=new Font("Segoe UI Semibold",11.25f);
    readonly Font actionFont=new Font("Segoe UI Semibold",10.5f);
    readonly Font noteFont=new Font("Segoe UI",9.75f);
    readonly Font chipFont=new Font("Segoe UI Semibold",9);
    readonly RadioButton standardMode, advancedMode;
    readonly Panel sheet,progress,logFrame;
    readonly Label[] stages=new Label[3];
    readonly Label progressKey,progressTarget,progressBuild;
    bool result,repairing,warningMark;
    int currentStage,stageCount;
    readonly List<Control> inputs = new List<Control>();
    readonly Control[] advancedViews;
    bool expanded, probing, selecting, busy, waiting, identified;
    string recovery="", plan="blocked", logFile;
    bool Advanced { get { return advancedMode.Checked; } }
    string Mode { get { return Modes[task.SelectedIndex]; } }
    bool Connect { get { return !Advanced || Mode == "install" || Mode == "link"; } }
    bool NeedsSource { get { return Advanced && Mode!="install" && Mode!="build" && SourcePath==""; } }
    bool NeedsDiscord { get { return Advanced && Connect && DiscordPath==""; } }
    bool MustQuit { get { return Connect || Mode=="client" || Mode=="restore"; } }
    string DiscordPath { get { return discord.SelectedItem as string ?? ""; } }
    string SourcePath { get { return SelectedSource(source); } }
    string SourceFolder { get { return SourcePath=="" ? Path.Combine(Home,"clients",mod.Text) : SourcePath; } }
    static string SelectedSource(ComboBox box) {
        var path=box.SelectedItem as string;
        return path==null || !Path.IsPathRooted(path) ? "" : path;
    }
    static string ShortPath(string path, ComboBox box) {
        if(!Path.IsPathRooted(path)) return path;
        string leaf=Path.GetFileName(path), parent=Path.GetDirectoryName(path);
        var matches=box.Items.Cast<string>().Where(p=>Path.IsPathRooted(p) &&
            String.Equals(Path.GetFileName(p),leaf,StringComparison.OrdinalIgnoreCase)).ToArray();
        // Show a differing parent even when two checkouts have the same name.
        string prefix="";
        if(matches.Length>1) {
            prefix=(Array.IndexOf(matches,path)+1)+" · ";
            while(parent!=null) {
                string part=Path.GetFileName(parent);
                if(String.IsNullOrEmpty(part)) break;
                leaf=part+Path.DirectorySeparatorChar+leaf;
                if(matches.Count(p=>p.EndsWith(Path.DirectorySeparatorChar+leaf,StringComparison.OrdinalIgnoreCase))==1) break;
                parent=Path.GetDirectoryName(parent);
            }
        }
        if(leaf.Length>32) leaf=leaf.Substring(0,12)+"…"+leaf.Substring(leaf.Length-19);
        var root=Path.GetPathRoot(path);
        var parts=path.Substring(root.Length).Split(Path.DirectorySeparatorChar);
        if(matches.Length>1) return prefix+leaf;
        if(parts.Length<3 && path.Length<=34) return path;
        // Never spend the whole field on an unusually long drive or parent name.
        string compact=root+parts[0]+"\\…\\"+(parts.Length>3?parts[parts.Length-2]+"\\":"")+leaf;
        return compact.Length<=39?compact:leaf;
    }

    T Add<T>(T c,int x,int y,int w,int h) where T:Control {
        c.SetBounds(x,y,w,h); Controls.Add(c); return c;
    }
    Label TextLine(string title,int x,int y,int w,int h,Font font=null) {
        return Add(new Label {Text=title,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false,AutoEllipsis=true,
            BackColor=y>=176 && y<354?Surface:Paper,ForeColor=Muted,Font=font??Font},x,y,w,h);
    }
    ValueLine Value(int x,int y,int width) {
        return Add(new ValueLine(this){Font=valueFont,BackColor=Surface,UseMnemonic=false},x,y,width,40);
    }
    ComboBox SelectBox(string name,int y,int width,bool folder=false) {
        var c=Add(new Picker(this) {DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName=name,
            Font=actionFont,ItemHeight=23,ForeColor=Ink,BackColor=Card,
            DropDownWidth=folder?620:width,FormattingEnabled=folder},173,y,width,31);
        if(folder) {
            c.Format+=delegate(object sender,ListControlConvertEventArgs e) { e.Value=ShortPath((string)e.ListItem,c); };
            c.SelectedIndexChanged+=delegate { paths.SetToolTip(c,c.SelectedItem as string); };
        }
        inputs.Add(c); return c;
    }
    RadioButton ModeButton(string title,int x,int w) {
        var b=Add(new RadioButton{Text=title,Appearance=Appearance.Button,FlatStyle=Contrast?FlatStyle.System:FlatStyle.Flat,
            TextAlign=ContentAlignment.MiddleCenter,UseVisualStyleBackColor=false,BackColor=Surface},x,25,w,30);
        if(!Contrast) b.Paint+=delegate(object sender,PaintEventArgs e) {
            var g=e.Graphics;
            g.Clear(Surface);
            if(b.Checked) Round(g,b.ClientRectangle,4,Card,Rule);
            else if(b.Enabled && b.ClientRectangle.Contains(b.PointToClient(MousePosition))) Round(g,b.ClientRectangle,4,Soft,Color.Transparent);
            TextRenderer.DrawText(g,title,b.Checked?DisplayFont(actionFont):b.Font,b.ClientRectangle,b.Checked?Ink:Muted,LineStyle|TextFormatFlags.HorizontalCenter);
            if(b.Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(b.ClientRectangle,-3,-3),Ink,Card);
        };
        inputs.Add(b);
        return b;
    }
    Command Btn(string name,int x,int y,int w,EventHandler click,bool disable=true,string symbol="") {
        var b=Add(new Command(this) {Text=name,FlatStyle=Contrast?FlatStyle.System:FlatStyle.Flat,BackColor=y>=176 && y<354?Surface:Paper,
            Font=actionFont,ForeColor=Accent,Symbol=symbol,UseVisualStyleBackColor=false},x,y,w,34);
        b.Click+=click;
        if(disable) inputs.Add(b);
        return b;
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
    static extern int SHDefExtractIcon(string file,int index,uint flags,out IntPtr large,IntPtr small,uint size);
    [DllImport("user32.dll")]
    static extern bool DestroyIcon(IntPtr icon);
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int bytes);

    // Request the embedded artwork at the displayed size.
    static Bitmap Logo(int size) {
        IntPtr icon;
        if(SHDefExtractIcon(Application.ExecutablePath,0,0,out icon,IntPtr.Zero,(uint)size)==0 && icon!=IntPtr.Zero) {
            try { using(var image=System.Drawing.Icon.FromHandle(icon)) return image.ToBitmap(); }
            finally { DestroyIcon(icon); }
        }
        using(var fallback=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath))
            return fallback==null?null:fallback.ToBitmap();
    }
    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e);
        if(dark && !Contrast) {
            // Older Windows versions ignore the dark title bar request.
            const int DWMWA_USE_IMMERSIVE_DARK_MODE=20;
            int enabled=1;
            DwmSetWindowAttribute(Handle,DWMWA_USE_IMMERSIVE_DARK_MODE,ref enabled,sizeof(int));
        }
    }
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [StructLayout(LayoutKind.Sequential)] struct DpiRect { public int left,top,right,bottom; }
    int dpi=96;
    bool marked,applyingDpi,dpiApplied;
    readonly Panel viewport=new Panel {AutoScroll=true};
    readonly Panel content=new Panel();
    bool compactLayout;
    readonly List<Action> scaleControls=new List<Action>();
    readonly List<Action<int>> fitControls=new List<Action<int>>();
    int widthReduction;
    readonly Dictionary<Font,Font> displayFonts=new Dictionary<Font,Font>();
    readonly List<Font> retiredFonts=new List<Font>();
    int ScaleX(int n) { return (int)Math.Round(n*dpi/96.0,MidpointRounding.AwayFromZero); }
    Font DisplayFont(Font design) {
        Font font;
        // WinForms retains the old Font when assigned an equal one. Reuse
        // it for repeated suggested bounds and for equal rounded pixel sizes.
        int pixels=(int)Math.Round(design.SizeInPoints*dpi/72.0,MidpointRounding.AwayFromZero);
        if(displayFonts.TryGetValue(design,out font)) {
            if(font.Size==pixels) return font;
            retiredFonts.Add(font);
        }
        return displayFonts[design]=new Font(design.FontFamily,pixels,design.Style,GraphicsUnit.Pixel);
    }
    // Rebuild from the original 96-DPI coordinates on every move. Scaling the
    // last rounded bounds instead would shift controls on repeated round trips.
    void RecordLayout(Control parent) {
        foreach(Control c in parent.Controls) {
            var r=c.Bounds;
            var font=c.Font;
            var picker=c as Picker;
            int dropdown=picker==null?0:picker.DropDownWidth;
            // Refit from design coordinates when the usable width changes,
            // including when opening history adds a vertical scrollbar.
            if(c==rescan || c==showApp || c==showSource ||
                c==choose || c==locate || c==copySource || c==openLog)
                fitControls.Add(n=>c.Left=ScaleX(r.Left)-n);
            if(c==source || c==discord)
                fitControls.Add(n=>c.Width=ScaleX(r.Right)-ScaleX(r.Left)-Math.Max(0,n-ScaleX(55)));
            if(c==sheet || c==clientValue || c==pathLabel ||
                c==progress || c==progressBuild || c==progressTarget || c==logFrame || c==log)
                fitControls.Add(n=>c.Width=ScaleX(r.Right)-ScaleX(r.Left)-n);
            scaleControls.Add(delegate {
                c.Font=DisplayFont(font);
                if(picker!=null) {
                    picker.ItemHeight=ScaleX(23);
                    picker.DropDownWidth=ScaleX(dropdown);
                }
                c.SetBounds(ScaleX(r.Left),ScaleX(r.Top),ScaleX(r.Right)-ScaleX(r.Left),ScaleX(r.Bottom)-ScaleX(r.Top));
            });
            if(c is Panel) RecordLayout(c);
        }
    }
    void ApplyDpi(int next,Rectangle? suggested=null) {
        if(applyingDpi || next<=0 || (next==dpi && dpiApplied && !suggested.HasValue)) return;
        applyingDpi=true;
        SuspendLayout();
        try {
            dpi=next;
            if(suggested.HasValue) Bounds=suggested.Value;
            Font=DisplayFont(bodyFont);
            foreach(var scale in scaleControls) scale();
            if(logo.Image==null || logo.Image.Width!=logo.Width) {
                var old=logo.Image;
                logo.Image=Logo(logo.Width);
                if(old!=null) old.Dispose();
            }
            PositionSummary();
            SizeToContent();
            dpiApplied=true;
        } finally {
            ResumeLayout();
            foreach(var font in retiredFonts) font.Dispose();
            retiredFonts.Clear();
            applyingDpi=false;
        }
        Invalidate(true);
    }
    protected override void OnLoad(EventArgs e) {
        int initial;
        try { initial=(int)GetDpiForWindow(Handle); }
        catch(EntryPointNotFoundException) { using(var g=CreateGraphics()) initial=(int)g.DpiX; }
        ApplyDpi(initial);
        if(StartPosition==FormStartPosition.CenterScreen) CenterToScreen();
        base.OnLoad(e);
    }
    protected override void OnResizeEnd(EventArgs e) {
        base.OnResizeEnd(e);
        // Moving between monitors with the same DPI can still change the work area.
        if(dpiApplied) SizeToContent();
    }
    protected override void WndProc(ref Message m) {
        const int WM_DPICHANGED=0x02e0;
        if(m.Msg==WM_DPICHANGED && scaleControls.Count!=0 && !applyingDpi) {
            var area=(DpiRect)Marshal.PtrToStructure(m.LParam,typeof(DpiRect));
            ApplyDpi((int)m.WParam&0xffff,Rectangle.FromLTRB(area.left,area.top,area.right,area.bottom));
            m.Result=IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
    }
    Installer(bool smoke) {
        try {
            object light=Microsoft.Win32.Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1);
            dark=Object.Equals(light,0);
        } catch(System.Security.SecurityException) { dark=false; }
        Text="StreamWindows Installer"; StartPosition=FormStartPosition.CenterScreen;
        FormBorderStyle=FormBorderStyle.FixedSingle; MaximizeBox=false;
        AutoScaleMode=AutoScaleMode.None;
        Font=bodyFont; BackColor=Paper; DoubleBuffered=true;
        ClientSize=new Size(710,638);
        logo=Add(new PictureBox {Image=Logo(40),SizeMode=PictureBoxSizeMode.Zoom},30,20,40,40);
        logo.Disposed+=delegate { if(logo.Image!=null) logo.Image.Dispose(); };
        TextLine("StreamWindows",78,15,270,28,brand).ForeColor=Ink;
        TextLine("Installer  ·  v1.3.4",79,42,270,21,noteFont);
        standardMode=ModeButton("Standard",488,91);
        advancedMode=ModeButton("Advanced",580,96);
        standardMode.Checked=true;
        mark=TextLine("",30,102,30,30);
        mark.Visible=false;
        mark.Paint+=DrawMark;
        status=TextLine("",24,99,656,37,headline);
        status.ForeColor=Ink;
        advice=TextLine("",27,137,655,39);
        advice.Font=adviceFont;
        advice.TextAlign=ContentAlignment.TopLeft;

        sheet=Add(new Panel{BackColor=Paper},30,176,650,178);
        sheet.Paint+=delegate(object sender,PaintEventArgs e){
            DrawRows(e.Graphics,sheet.ClientRectangle,4);
            if(Contrast) return;
            foreach(var label in new[]{clientKey,keys[0],keys[1],keys[2]}) {
                string glyph=label.Text=="Source"?"folder":label.Text=="Discord"?"display":"layers";
                IconLine(e.Graphics,glyph,ScaleX(24),label.Top+label.Height/2,Muted);
            }
        };
        clientKey=TextLine("Client",71,179,97,40);
        mod=SelectBox("Client",184,132);
        mod.Items.AddRange(new object[]{"Vencord","Equicord"}); mod.SelectedIndex=0;
        detected=Value(313,179,135); detected.Set("", "", "Detected",true);
        clientValue=Value(173,179,485);
        rescan=Btn("Rescan",584,182,86,delegate { Scan(); },true,"refresh");
        for(int i=0;i<3;i++) {
            keys[i]=TextLine("",71,223+44*i,97,40);
            keys[i].TextChanged+=delegate { sheet.Invalidate(); };
            values[i]=Value(173,223+44*i,490);
        }
        showApp=Btn("Show path",577,270,100,delegate { ShowPath("Discord",DiscordPath); },false);
        showSource=Btn("Show path",577,314,100,delegate { ShowPath("Source",SourceFolder); },false);
        int before=Controls.Count;
        task=SelectBox("Action",228,198); task.Items.AddRange(Tasks); task.SelectedIndex=0;
        source=SelectBox("Source",272,333,true);
        choose=Btn("Choose…",575,270,100,delegate { PickSource(); });
        discord=SelectBox("Discord",316,333,true);
        locate=Btn("Locate…",575,314,100,delegate { PickDiscord(); });
        copySource=Btn("Copy path",576,314,100,delegate { CopyPath(SourceFolder); },false);
        reveal=Btn("Show full source path",173,314,184,delegate { ShowPath("Source",SourceFolder); },false);
        reveal.LeftAlign=true; reveal.ForeColor=Muted; reveal.Font=Font;
        pathLabel=TextLine("",171,311,388,40);
        advancedViews=Controls.Cast<Control>().Skip(before).ToArray();
        // Keep the entire editor out of the tab order while the progress view is shown.
        foreach(var child in Controls.Cast<Control>().Skip(Controls.IndexOf(sheet)+1).ToArray()) {
            child.Location=new Point(child.Left-sheet.Left,child.Top-sheet.Top);
            sheet.Controls.Add(child);
        }
        progress=Add(new Panel{BackColor=Paper,Visible=false},30,176,650,178);
        progress.Paint+=DrawProgress;
        for(int i=0;i<3;i++) stages[i]=StageText("",i*220,13,210,actionFont);
        StageText("Build",15,75,115,Font);
        progressBuild=StageText("",141,75,490,valueFont);
        progressKey=StageText("",15,119,115,Font);
        progressTarget=StageText("",141,119,490,valueFont);
        progress.BringToFront();

        details=Btn("Details",20,388,81,delegate { ShowDetails(!expanded); },false,"right");
        updates=Btn("Check for updates",101,388,148,CheckUpdates,false);
        details.ForeColor=updates.ForeColor=Muted;
        start=Btn("Continue",492,385,188,Run);
        start.Height=40; start.Font=valueFont; start.Primary=true; start.ForeColor=Color.White;
        working=Add(new Command(this){Pending=true,Font=valueFont,Enabled=false,BackColor=Paper,ForeColor=Muted},492,385,188,40);
        working.Visible=false;
        AcceptButton=start;

        history=TextLine("Setup history",28,445,160,34,actionFont);
        history.ForeColor=Ink;
        scanResult=Btn("Rescan",244,445,110,delegate { Scan(); },true,"refresh");
        git=Btn("Get Git",402,445,100,delegate { Open("https://git-scm.com/install/windows"); },false);
        openLog=Btn("Open full log",548,445,138,delegate { if(logFile!=null) Open(logFile); },false,"open");
        logFrame=Add(new Panel{BackColor=Paper},30,484,650,126);
        logFrame.Paint+=delegate(object sender,PaintEventArgs e){ Round(e.Graphics,logFrame.ClientRectangle,6,Surface,Rule); };
        log=Add(new TextBox{Multiline=true,ReadOnly=true,BorderStyle=BorderStyle.None,ScrollBars=ScrollBars.Vertical,BackColor=Surface,
            ForeColor=Ink,Font=logFont,AccessibleName="Setup history",
            Text="Logs stay on this PC."},44,498,622,98);
        logFrame.SendToBack();
        content.Paint+=DrawFrame;
        Paint+=delegate(object sender,PaintEventArgs e) {
            if(compactLayout) using(var pen=new Pen(Rule))
                e.Graphics.DrawLine(pen,0,viewport.Bottom,ClientSize.Width,viewport.Bottom);
        };
        standardMode.CheckedChanged+=delegate {
            if(!standardMode.Checked) return;
            DisplayMode(); Sources(); if(!smoke) Check(false);
        };
        advancedMode.CheckedChanged+=delegate {
            if(!advancedMode.Checked) return;
            DisplayMode(); ReviewTask();
        };
        mod.SelectedIndexChanged+=delegate {
            if(selecting) return;
            Sources(); if(!Advanced) Check(false); else ReviewTask();
        };
        task.SelectedIndexChanged+=delegate { ReviewTask(); };
        source.SelectionChangeCommitted+=delegate { ReviewTask(); };
        discord.SelectionChangeCommitted+=delegate { ReviewTask(); };
        Disposed+=delegate {
            foreach(var font in displayFonts.Values) font.Dispose();
            bodyFont.Dispose(); adviceFont.Dispose(); logFont.Dispose();
            paths.Dispose(); headline.Dispose(); valueFont.Dispose(); brand.Dispose();
            actionFont.Dispose(); noteFont.Dispose(); chipFont.Dispose();
        };
        FormClosing+=delegate(object sender,FormClosingEventArgs e) { if(busy) {e.Cancel=true; status.Text="Wait for the current operation to finish."; } };
        RecordLayout(this);
        // Keep the action buttons on the form. Scrolling moves only the content
        // panel, so all design coordinates stay independent of the scroll offset.
        foreach(var child in Controls.Cast<Control>().ToArray())
            if(child!=start && child!=working && child!=details && child!=updates) content.Controls.Add(child);
        viewport.Controls.Add(content);
        Controls.Add(viewport);
        viewport.SendToBack();
        viewport.TabIndex=0;
        Sources(); DisplayMode(); Changed(); ShowDetails(false);
        if (!smoke) Shown+=delegate { Scan(); };
        else SmokeTest();
    }
    void CheckSummaryLayout(int expectedTop,int action,int historyRow) {
        if(sheet.Top!=ScaleX(expectedTop)) throw new InvalidOperationException("Summary is misplaced.");
        var bounds=content.ClientRectangle;
        if(!ClientRectangle.Contains(start.Bounds) || !bounds.Contains(sheet.Bounds) ||
            (expanded && !bounds.Contains(logFrame.Bounds)) || (compactLayout && start.Top<viewport.Bottom))
            throw new InvalidOperationException("Installer controls exceed the layout at "+dpi+" DPI.");
        using(var bitmap=new Bitmap(bounds.Width,bounds.Height))
        using(var g=Graphics.FromImage(bitmap))
        using(var paint=new PaintEventArgs(g,bounds)) {
            DrawFrame(this,paint);
            foreach(int row in new[]{action,historyRow}) {
                // In compact mode only the expanded history divider scrolls
                // with the content. The action divider is painted on the form.
                if(row==0 || (compactLayout && (!expanded || row==historyRow))) continue;
                int y=ScaleX(row), x=bounds.Width/2;
                if(bitmap.GetPixel(x,y).ToArgb()!=Rule.ToArgb() || bitmap.GetPixel(x,y-1).A!=0 || bitmap.GetPixel(x,y+1).A!=0)
                    throw new InvalidOperationException("Misplaced or double divider at row "+row);
            }
        }
    }
    void CheckDpiChanges() {
        string savedLog=log.Text, savedSource=SourcePath, savedDiscord=DiscordPath;
        var action=start.Bounds;
        foreach(int next in new[]{120,144,168,192,120,96}) {
            ApplyDpi(next);
            if(status.Font.Unit!=GraphicsUnit.Pixel || status.Font.Size!=ScaleX(25) ||
                advice.Font.Unit!=GraphicsUnit.Pixel || advice.Font.Size!=ScaleX(15) || log.Font.Size!=ScaleX(13))
                throw new InvalidOperationException("Unscaled installer text at "+next+" DPI.");
            if((!compactLayout && (start.Right!=sheet.Right || start.Bottom>ScaleX(439))) || mod.Left!=values[0].Left ||
                status.Right!=sheet.Right || status.Left!=ScaleX(65) || logo.Image.Width!=logo.Width)
                throw new InvalidOperationException("Misaligned installer controls at "+next+" DPI.");
            CheckSummaryLayout(177,371,440);
            if(!expanded || log.Text!=savedLog || SourcePath!=savedSource || DiscordPath!=savedDiscord || start.Text!="Repair connection")
                throw new InvalidOperationException("DPI change lost the current repair.");
        }
        if(start.Bounds!=action || !ClientRectangle.Contains(start.Bounds))
            throw new InvalidOperationException("DPI round trip moved the primary action.");
    }
    void SmokeTest() {
        if((System.Net.ServicePointManager.SecurityProtocol&System.Net.SecurityProtocolType.Tls12)==0)
            throw new InvalidOperationException("Update checks need TLS 1.2.");
        if(!ReleaseMessage("v1.3.5").Contains("available") || !ReleaseMessage("v1.3.4").Contains("No newer"))
            throw new InvalidOperationException("Version comparison failed.");
        advancedMode.Checked=true;
        if(!Advanced || !advancedViews.Contains(task) || !advancedViews.Contains(locate)) throw new InvalidOperationException("Advanced controls missing.");
        source.Items.Clear(); source.Items.Add("New managed copy of Vencord"); source.SelectedIndex=0;
        foreach(int i in new []{1,3,4,5,6}) {
            task.SelectedIndex=i; ReviewTask();
            if(i==3 && (keys[2].Text!="What stays" || !pathLabel.Text.Contains("other plugins")))
                throw new InvalidOperationException("Removal summary missing.");
            if(!NeedsSource || start.Text!="Choose source…" || !((string)source.SelectedItem).Contains("existing")) throw new InvalidOperationException("Missing source action.");
        }
        task.SelectedIndex=2;
        if(!((string)source.SelectedItem).Contains("New managed") || locate.Enabled || discord.Enabled || !advice.Text.Contains("restart Discord") || !start.Text.StartsWith("Build only"))
            throw new InvalidOperationException("Build only controls are inconsistent.");
        string parent=Path.Combine(RuntimeDir,new string('x',72));
        string first=Path.Combine(parent,"alpha","Vencord"), second=Path.Combine(parent,"beta","Vencord");
        source.Items.Add(first); source.Items.Add(second); source.SelectedItem=second;
        if(source.GetItemText(first)==source.GetItemText(second) || SourcePath!=second) throw new InvalidOperationException("Source ambiguity.");
        source.Items.Add(Path.Combine(parent,"Vencord-nightly"));
        if(!source.GetItemText(source.Items[3]).EndsWith("Vencord-nightly") || Steps().Contains("Connect"))
            throw new InvalidOperationException("Build-only source or progress incorrect.");
        task.SelectedIndex=1;
        if(start.Text!="Locate Discord…") throw new InvalidOperationException("Missing location action.");
        discord.Items.Add(Path.Combine(RuntimeDir,"Discord")); discord.SelectedIndex=0; ReviewTask();
        if(!locate.Enabled || !discord.Enabled || !start.Text.StartsWith("Repair")) throw new InvalidOperationException("Repair controls missing.");
        QuitNotice();
        Run(start,EventArgs.Empty);
        if(waiting || busy || SourcePath!=second || !start.Text.StartsWith("Repair"))
            throw new InvalidOperationException("Check again must preserve the target and wait for confirmation.");
        task.SelectedIndex=4;
        if(locate.Enabled || discord.Enabled || !start.Text.StartsWith("Restore " + RollbackVersion)) throw new InvalidOperationException("Plugin restore selection failed.");
        task.SelectedIndex=6;
        if(locate.Enabled || discord.Enabled || !start.Text.StartsWith("Restore previous")) throw new InvalidOperationException("Restore selection failed.");
        standardMode.Checked=true;
        if(!Connect || Advanced) throw new InvalidOperationException("Standard mode lost the Discord check.");
        foreach(var pair in new []{"source|Choose source…","discord|Locate Discord…","rescan|Rescan"}) {
            var test=pair.Split('|');
            log.Text="SWPLAN|blocked|Equicord||Unknown|Arbitrary message|"+test[0];
            ShowPlan(); Changed();
            if(start.Text!=test[1]) throw new InvalidOperationException("Wrong recovery.");
        }
        log.Text="SWPLAN|install|Equicord||None|Download and connect.";
        ShowPlan(); Changed();
        if(identified || start.Text!="Install StreamWindows") throw new InvalidOperationException("First install action.");
        log.Text="SWPLAN|update|Equicord|Equicord|1.1.4-stable|Back up and update.|detected";
        ShowPlan(); Changed();
        if(values[0].Note!="Included in this installer" || detected.Badge!="Detected" ||
            !sheet.Bounds.Equals(progress.Bounds) || (!compactLayout && start.Top<sheet.Bottom) || mod.Left!=values[0].Left)
            throw new InvalidOperationException("Installer layout misaligned.");
        SetBusy(true); Phase("connect");
        if(currentStage!=2 || stages[1].Text!="Build" || stages[2].Text!="Connecting…" ||
            progressTarget.Text!=Channel() || plan!="update" || result)
            throw new InvalidOperationException("Progress claimed a result before verification.");
        SetBusy(false);
        if(!identified || !values[0].Text.Contains("1.1.4") || values[0].Text.Contains("-stable") ||
            !log.Text.Contains("1.1.4-stable")) throw new InvalidOperationException("Update summary.");
        QuitNotice();
        if(!waiting || start.Text!="Check again") throw new InvalidOperationException("Quit action.");
        log.Text="SWPLAN|ready|Equicord|Equicord|1.3.4|Open Discord.";
        ShowPlan(); Changed();
        if(start.Text!="Open Discord" || values[0].Badge!="Connected" || values[1].Text!="Ctrl + Alt + M" || keys[2].Text!="Source" || !advice.Text.Contains("Equicord") || expanded)
            throw new InvalidOperationException("Connected summary.");
        CheckSummaryLayout(176,370,0);
        int compact=ClientSize.Height;
        log.Text="SWPLAN|git|Vencord||Unknown|Install Git for Windows.";
        ShowPlan(); Changed();
        if(start.Text!="Get Git") throw new InvalidOperationException("Missing Git recovery.");
        foreach(string name in new []{"runtime","checks","download","dependencies","build","verify","connect","switch","restore"}) {
            string before=status.Text;
            Phase(name);
            if(status.Text==before || status.Text.Contains(" of 5")) throw new InvalidOperationException("Missing phase "+name);
        }
        Phase("build");
        if(!status.Text.Contains("Building Vencord")) throw new InvalidOperationException("Build phase missing.");
        log.Text="A repair failed.";
        source.Items.Add(second); source.SelectedItem=second;
        Finished(21);
        if(SourcePath!=second || plan!="link") throw new InvalidOperationException("Repair changed source.");
        if(start.Text!="Repair connection" || !log.Text.Contains("failed") || clientValue.Badge!="Verified" ||
            keys[1].Text!="Connection" || values[1].Text!="Verification failed" || Steps().Contains("Build"))
            throw new InvalidOperationException("Lost repair context.");
        if(Steps()[1]!="Verify" || clientKey.Text!="Build" || keys[2].Text!="Source" || !repairing)
            throw new InvalidOperationException("Repair summary missing.");
        if(!expanded || (!compactLayout && ClientSize.Height<=compact)) throw new InvalidOperationException("History did not expand.");
        CheckSummaryLayout(177,371,440);
        CheckDpiChanges();
        ShowDetails(false);
        CheckSummaryLayout(176,370,0);
        ShowDetails(true);
        CheckSummaryLayout(177,371,440);
        Finished(20);
        CheckSummaryLayout(176,370,439);
        if(start.Text!="Rebuild and repair") throw new InvalidOperationException("Wrong rebuild action.");
        ShowDetails(false);
        if(ClientSize.Height!=compact) throw new InvalidOperationException("History did not collapse.");
        string version=Path.Combine(RuntimeDir,"app-1.0.1");
        string loader=Path.Combine(version,"resources","app.asar");
        Directory.CreateDirectory(loader);
        File.WriteAllText(Path.Combine(loader,"package.json"),"{\"main\":\"index.js\"}");
        File.WriteAllText(Path.Combine(loader,"index.js"),"");
        if(!HasDiscordResources(version)) throw new InvalidOperationException("Missing unpacked Discord loader.");
    }
    static string ReleaseMessage(string tag) {
        if(tag==null || !System.Text.RegularExpressions.Regex.IsMatch(tag,@"^v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}\z"))
            throw new FormatException();
        var latest=new Version(tag.Substring(1));
        return latest>new Version("1.3.4") ? "StreamWindows "+tag+" is available." :
            "No newer stable release found. This installer includes v1.3.4.";
    }
    async void CheckUpdates(object sender,EventArgs e) {
        var button=(Button)sender;
        button.Enabled=false; button.Text="Checking GitHub...";
        string result;
        try {
            using(var http=new System.Net.Http.HttpClient()) {
                http.Timeout=TimeSpan.FromSeconds(8);
                http.DefaultRequestHeaders.UserAgent.ParseAdd("StreamWindows/1.3.4");
                var json=await http.GetStringAsync("https://api.github.com/repos/FrostByte404/StreamWindows/releases/latest");
                var release=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Dictionary<string,object>>(json);
                result=ReleaseMessage(release["tag_name"] as string);
            }
        } catch { result="Could not check GitHub. You can still install this version."; }
        if(IsDisposed)return;
        button.Enabled=true; button.Text="Check for updates";
        if(MessageBox.Show(this,result+"\n\nOpen the Releases page in your browser?","StreamWindows updates",
          MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes)
            Open("https://github.com/FrostByte404/StreamWindows/releases/latest");
    }
    void Open(string path) {
        try { Process.Start(new ProcessStartInfo(path){ UseShellExecute=true }); }
        catch(Exception ex) { status.Text=ex.Message; }
    }
    void CopyPath(string path) {
        try { Clipboard.SetText(path); }
        catch(System.Runtime.InteropServices.ExternalException) { MessageBox.Show(this,path,"Copy this path"); }
    }
    void ShowPath(string name,string path) {
        if(MessageBox.Show(this,path+"\n\nCopy the full path?",name+" path",MessageBoxButtons.YesNo,
            MessageBoxIcon.Information)==DialogResult.Yes) CopyPath(path);
    }
    // Expanded repair has one extra logical pixel above the summary. Keep the
    // card and both rules together, including retries that don't resize the form.
    int RepairOffset { get { return repairing && expanded && !busy ? 1 : 0; } }
    void PositionSummary() {
        int top=ScaleX(176+RepairOffset);
        if(sheet.Top==top) return;
        sheet.Top=top;
        content.Invalidate();
    }
    // Paint in logical units. The angled windows and lake stay sharp at each DPI.
    void DrawArtwork(Graphics g) {
        var state=g.Save();
        g.TranslateTransform(sheet.Right-ScaleX(111),ScaleX(86));
        g.ScaleTransform(dpi/96f,dpi/96f);
        g.SmoothingMode=SmoothingMode.AntiAlias;
        using(var glow=new GraphicsPath()) {
            glow.AddEllipse(-116,-81,224,162);
            using(var brush=new PathGradientBrush(glow)) {
                brush.CenterColor=Color.FromArgb(145,122,101,255);
                brush.SurroundColors=new[]{Color.Transparent};
                g.FillPath(brush,glow);
            }
        }
        using(var outline=new Pen(Color.FromArgb(185,207,206,255),1.6f))
        using(var frame=new GraphicsPath()) {
            frame.AddArc(-74,-44,14,14,180,90);
            frame.AddArc(60,-44,14,14,270,90);
            frame.AddArc(60,30,14,14,0,90);
            frame.AddArc(-74,30,14,14,90,90);
            frame.CloseFigure();
            for(int i=0;i<3;i++) {
                var layer=g.Save();
                g.TranslateTransform(-24+i*18,-4+i*5);
                g.RotateTransform(-15+i*10);
                using(var fill=new LinearGradientBrush(new Point(0,-46),new Point(0,46),
                    i==0?Color.FromArgb(69,88,151):Color.FromArgb(127,117,245),Color.FromArgb(32,31,87)))
                    g.FillPath(fill,frame);
                if(i==2) {
                    var clip=g.Save();
                    g.SetClip(frame,CombineMode.Intersect);
                    using(var sky=new LinearGradientBrush(new Point(0,-45),new Point(0,13),
                        Color.FromArgb(88,69,211),Color.FromArgb(255,154,167)))
                        g.FillRectangle(sky,-75,-45,150,57);
                    g.FillEllipse(Brushes.PeachPuff,7,-25,35,35);
                    using(var hills=new SolidBrush(Color.FromArgb(95,65,170)))
                        g.FillPolygon(hills,new[]{new Point(-75,-18),new Point(-38,0),new Point(-20,-6),
                            new Point(10,11),new Point(38,-5),new Point(48,0),new Point(75,-22),new Point(75,13),new Point(-75,13)});
                    using(var lake=new LinearGradientBrush(new Point(0,11),new Point(0,45),
                        Color.FromArgb(255,191,155),Color.FromArgb(80,67,183)))
                        g.FillRectangle(lake,-75,12,150,33);
                    using(var shore=new SolidBrush(Color.FromArgb(33,30,87))) {
                        g.FillPolygon(shore,new[]{new Point(-75,-8),new Point(-42,11),new Point(-18,15),
                            new Point(-45,18),new Point(2,45),new Point(-75,45)});
                        g.FillPolygon(shore,new[]{new Point(75,1),new Point(40,15),new Point(62,17),new Point(19,45),new Point(75,45)});
                    }
                    g.DrawLine(Pens.LemonChiffon,12,15,36,15);
                    g.DrawLine(Pens.LemonChiffon,17,19,30,19);
                    g.DrawLine(Pens.LemonChiffon,21,23,32,23);
                    g.Restore(clip);
                    using(var glass=new SolidBrush(Color.FromArgb(144,25,22,86))) g.FillEllipse(glass,-31,-21,38,38);
                    g.DrawEllipse(outline,-31,-21,38,38);
                    g.FillPolygon(Brushes.White,new[]{new Point(-17,-11),new Point(-17,7),new Point(-3,-2)});
                }
                var bar=g.Save();
                g.SetClip(frame,CombineMode.Intersect);
                using(var title=new SolidBrush(Color.FromArgb(52,54,83))) g.FillRectangle(title,-75,-45,150,13);
                g.DrawLine(Pens.Lavender,30,-38,36,-38);
                g.DrawRectangle(Pens.Lavender,46,-40.5f,5,5);
                g.DrawLine(Pens.Lavender,61,-40.5f,66,-35.5f);
                g.DrawLine(Pens.Lavender,66,-40.5f,61,-35.5f);
                g.Restore(bar);
                g.DrawPath(outline,frame);
                g.Restore(layer);
            }
        }
        g.TranslateTransform(86,1);
        g.RotateTransform(10);
        using(var cyan=new SolidBrush(Color.FromArgb(123,232,250))) g.FillEllipse(cyan,-18,-18,36,36);
        using(var pen=new Pen(Color.FromArgb(30,47,107),2.8f){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}) {
            g.DrawLine(pen,-6,6,6,-6);
            g.DrawLines(pen,new[]{new Point(-5,-6),new Point(6,-6),new Point(6,5)});
        }
        g.Restore(state);
    }
    void DrawFrame(object sender,PaintEventArgs e) {
        var g=e.Graphics;
        if(Illustrated) DrawArtwork(g);
        if(!Contrast) {
            var frame=Rectangle.Union(standardMode.Bounds,advancedMode.Bounds);
            frame.Inflate(ScaleX(4),ScaleX(4));
            Round(g,frame,7,Surface,Rule);
        }
        using(var pen=new Pen(Rule)) {
            foreach(int row in new []{80,370+RepairOffset,439+RepairOffset}) {
                if((compactLayout && row>=439) || (Illustrated && row==80)) continue;
                int y=ScaleX(row);
                g.DrawLine(pen,sheet.Left,y,sheet.Right,y);
            }
        }
    }
    void DrawRows(Graphics g,Rectangle box,int rows) {
        Round(g,box,9,Surface,Rule);
        using(var pen=new Pen(Rule)) for(int i=1;i<rows;i++) {
            int y=box.Top+1+i*(box.Height-2)/rows;
            g.DrawLine(pen,box.Left+ScaleX(17),y,box.Right-ScaleX(17),y);
        }
    }
    void DrawMark(object sender,PaintEventArgs e) {
        var g=e.Graphics;
        Round(g,mark.ClientRectangle,15,warningMark?Tone(0xfff0d6,0x4b381f,SystemColors.Window):Mint,Color.Transparent);
        IconLine(g,warningMark?"warning":"check",mark.Width/2,mark.Height/2,
            warningMark?Tone(0x8a4b00,0xffd291,SystemColors.WindowText):Good);
    }
    void DisplayMode() {
        foreach(var c in advancedViews) c.Visible=Advanced;
        foreach(var c in values) c.Visible=!Advanced;
        ClearSummary();
        if(Advanced) {
            keys[0].Text="Action"; keys[1].Text="Source"; keys[2].Text="Discord";
        }
        identified=waiting=false;
    }
    void ClearSummary() {
        result=repairing=false;
        clientKey.Text="Client";
        foreach(var label in keys) label.Text="";
        foreach(var row in values) row.Set("");
        showSource.Visible=showApp.Visible=detected.Visible=clientValue.Visible=false;
    }
    string Channel() {
        switch(Path.GetFileName(DiscordPath)) {
            case "Discord": return "Discord Stable";
            case "DiscordPTB": return "Discord PTB";
            case "DiscordCanary": return "Discord Canary";
            case "DiscordDevelopment": return "Discord Development";
            default: return Path.GetFileName(DiscordPath);
        }
    }
    void Summary(string version,bool known,bool repair=false) {
        bool ready=plan=="ready";
        result=ready || repair;
        repairing=repair;
        clientKey.Text=repair?"Build":"Client";
        keys[0].Text=repair?"Discord":"Plugin";
        keys[1].Text=repair?"Connection":ready?"Manager":"Discord";
        keys[2].Text="Source";
        clientValue.Set("");
        if(repair) {
            clientValue.Set(mod.Text+" with StreamWindows 1.3.4","","Verified",true);
            values[0].Set(Channel());
            values[1].Set("Verification failed");
        } else if(ready) {
            clientValue.Set(mod.Text,"on "+Channel());
            values[0].Set("StreamWindows "+version,"","Connected",true);
            values[1].Set("Ctrl + Alt + M","Default shortcut after enabling");
        } else {
            if(version=="Unknown") values[0].Set("Installed version unknown","Installer includes 1.3.4");
            else if(version=="None" || version=="1.3.4") values[0].Set("StreamWindows 1.3.4");
            else values[0].Set(version+"    →    1.3.4","Included in this installer");
            values[1].Set(Channel());
        }
        if(!known) values[2].Set("Not selected");
        else if(SourcePath=="") values[2].Set("New "+mod.Text+" folder","","Managed");
        else values[2].Set(Path.GetFileName(SourcePath),"","Managed");
        PositionValues();
        showApp.Visible=!ready && DiscordPath!="";
        showSource.Visible=known;
        paths.SetToolTip(clientValue,DiscordPath);
        paths.SetToolTip(showApp,DiscordPath); paths.SetToolTip(showSource,known ? SourceFolder : "");
    }
    void PositionValues() {
        for(int i=0;i<3;i++) values[i].Width=ScaleX(i==2 || (repairing?i==0:i==1)?390:490)-widthReduction;
        showApp.Top=values[repairing?0:1].Top+(values[0].Height-showApp.Height)/2;
    }
    void ShowDetails(bool visible) {
        expanded=visible;
        PositionSummary();
        history.Visible=log.Visible=logFrame.Visible=visible;
        openLog.Visible=visible && logFile!=null;
        openLog.Enabled=logFile!=null;
        git.Visible=visible && Advanced && plan=="git";
        scanResult.Visible=visible && result && !busy && !waiting;
        details.Symbol=visible?"up":"right";
        details.AccessibleDescription=visible?"Hide setup history":"Show setup history";
        details.Invalidate();
        SizeToContent();
        if(visible && compactLayout) viewport.AutoScrollPosition=new Point(0,content.Height);
    }
    void SizeToContent() {
        var work=Screen.FromControl(this).WorkingArea;
        var frame=Size-ClientSize;
        int available=Screen.FromControl(this).WorkingArea.Height-(Height-ClientSize.Height);
        int width=ScaleX(710), logTop=ScaleX(484);
        logFrame.Height=Math.Max(2*start.Height,Math.Min(ScaleX(126),available-logTop-ScaleX(28)));
        log.Height=logFrame.Height-2*(log.Top-logFrame.Top);
        int height=expanded?logTop+logFrame.Height+ScaleX(28):ScaleX(439);
        int extra=height>available ? SystemInformation.VerticalScrollBarWidth : 0;
        var client=new Size(Math.Min(width+extra,work.Width-frame.Width),Math.Min(height,available));
        // Framework ClientSize uses system-DPI title bar metrics. Once the
        // handle exists, keep the actual frame thickness on this monitor.
        if(IsHandleCreated) Size=client+frame;
        else ClientSize=client;
        if(Visible) Location=new Point(Math.Max(work.Left,Math.Min(Left,work.Right-Width)),
            Math.Max(work.Top,Math.Min(Top,work.Bottom-Height)));

        // Windows can impose a smaller maximum than the requested outer size.
        // Use the resulting client rectangle for both axes, including at high DPI.
        compactLayout=ClientSize.Width<width || ClientSize.Height<height;
        int strip=ScaleX(439)-ScaleX(370);
        int removed=compactLayout ? strip : 0;
        int shift=logTop-removed-logFrame.Top;
        foreach(var child in new Control[]{history,scanResult,git,openLog,logFrame,log}) child.Top+=shift;
        int secondary=details.Width+updates.Width, group=secondary+ScaleX(20)+start.Width;
        bool wrap=ClientSize.Width<group;
        int footer=compactLayout ? (wrap?ScaleX(105):strip) : 0;
        FitContent(new Size(ClientSize.Width,ClientSize.Height-footer),height-removed);
        if(compactLayout) {
            int left=(ClientSize.Width-(wrap?secondary:group))/2;
            int middle=viewport.Bottom+footer/2;
            details.Location=new Point(left,wrap?viewport.Bottom+ScaleX(8):middle-details.Height/2);
            updates.Location=new Point(details.Right,details.Top);
            start.Location=new Point(wrap?(ClientSize.Width-start.Width)/2:left+group-start.Width,
                wrap?ClientSize.Height-start.Height-ScaleX(10):middle-start.Height/2);
        } else {
            details.Location=new Point(ScaleX(20),ScaleX(388));
            updates.Location=new Point(ScaleX(101),ScaleX(388));
            start.Location=new Point(ScaleX(492),ScaleX(385));
        }
        working.Location=start.Location;
        Invalidate(true);
    }
    void FitContent(Size view,int height) {
        viewport.AutoScrollPosition=Point.Empty;
        viewport.Size=view;
        // Keep the native text size. Use the gaps and flexible fields first,
        // retaining horizontal scrolling only below the minimum usable width.
        int scrollbar=height>viewport.Height ? Math.Max(ScaleX(18),SystemInformation.VerticalScrollBarWidth) : 0;
        int width=ScaleX(710);
        int fitted=Math.Max(ScaleX(590),Math.Min(width,viewport.Width-scrollbar));
        content.Size=new Size(fitted,height);
        viewport.AutoScrollMinSize=content.Size;
        widthReduction=width-fitted;
        foreach(var fit in fitControls) fit(widthReduction);
        scanResult.Left=ScaleX(244)-widthReduction/3;
        git.Left=ScaleX(402)-2*widthReduction/3;
        if(compactLayout || Contrast) {
            standardMode.Location=new Point(ScaleX(488)-widthReduction,ScaleX(25));
            advancedMode.Location=new Point(ScaleX(580)-widthReduction,ScaleX(25));
        } else {
            standardMode.Location=new Point(ScaleX(276),ScaleX(390));
            advancedMode.Location=new Point(ScaleX(368),ScaleX(390));
        }
        PositionStatus();
        PositionValues();
        for(int i=0;i<stageCount;i++) PositionStage(i);
    }
    bool Illustrated { get { return !Contrast && !compactLayout && !Advanced && !busy && !marked &&
        (plan=="update" || plan=="install"); } }
    void PositionStatus() {
        status.Left=ScaleX(marked?65:24);
        int right=sheet.Right-(Illustrated?ScaleX(236):0);
        status.Width=right-status.Left;
        advice.Width=right-advice.Left;
        content.Invalidate();
    }
    void State(string title,bool warning=false,bool success=false) {
        warningMark=warning;
        mark.Visible=marked=warning || success;
        mark.Invalidate();
        PositionStatus();
        status.Text=title;
        status.AccessibleName=(warning?"Attention. ":success?"Success. ":"")+title;
    }
    void ReviewTask() {
        if(!Advanced || busy) return;
        progress.Visible=false;
        waiting=MustQuit && !NeedsSource && !NeedsDiscord && Running();
        Changed();
        if(NeedsSource) {
            State("Choose an existing build",true);
            advice.Text=Mode=="remove" ? "To remove StreamWindows, select the "+mod.Text+" folder that contains it." :
                Mode=="link" ? "Choose the verified "+mod.Text+" build you want to connect to Discord." :
                Mode=="rollback" ? "Choose the "+mod.Text+" folder with StreamWindows 1.3.4 and a saved "+RollbackVersion+" copy." :
                "Choose the managed "+mod.Text+" folder you want to "+(Mode=="client"?"update.":"restore.");
        } else if(NeedsDiscord) {
            State("Choose a Discord installation",true);
            advice.Text="Locate the Discord folder you want to connect to "+mod.Text+".";
        } else if(waiting) QuitNotice();
        else {
            State(Mode=="build" ? "Build "+(SourcePath=="" ? mod.Text : Path.GetFileName(SourcePath)) : task.Text+" · "+mod.Text);
            advice.Text=Hints[task.SelectedIndex];
        }
    }
    void QuitNotice() {
        waiting=true;
        State(!Advanced && plan=="update" ? "Quit Discord to update" : "Quit Discord to continue",true);
        advice.Text="Right-click Discord in the Windows tray and choose Quit Discord. Then check again.";
        Changed();
    }
    void Changed() {
        PositionSummary();
        mod.Visible=!result;
        clientValue.Visible=result;
        detected.Visible=!Advanced && !result && identified;
        updates.Visible=!busy;
        scanResult.Visible=expanded && result && !busy && !waiting;
        if(waiting) start.Text="Check again";
        else if(Advanced) start.Text=NeedsSource?"Choose source…":NeedsDiscord?"Locate Discord…":task.Text+"…";
        else switch(plan) {
            case "install": start.Text="Install StreamWindows"; break;
            case "update": start.Text="Update to 1.3.4"; break;
            case "link": start.Text="Repair connection"; break;
            case "rebuild": start.Text="Rebuild and repair"; break;
            case "prepare": start.Text="Prepare and install"; break;
            case "ready": start.Text="Open Discord"; break;
            case "git": start.Text="Get Git"; break;
            default: start.Text=recovery=="source"?"Choose source…":recovery=="discord"?"Locate Discord…":"Rescan"; break;
        }
        rescan.Visible=!busy && !result && !waiting && (Advanced || start.Text!="Rescan");
        git.Visible=expanded && Advanced && plan=="git";
        discord.Enabled=locate.Enabled=Connect && !busy;
        discord.Visible=Advanced && Connect;
        locate.Visible=Advanced && Connect && !NeedsDiscord;
        choose.Visible=Advanced && !NeedsSource;
        copySource.Visible=Advanced && !Connect && !NeedsSource;
        bool missing=NeedsSource && source.Items.Count==1;
        source.Visible=Advanced && !missing;
        values[1].Visible=!Advanced || missing;
        if(missing) values[1].Set("","No existing source selected");
        pathLabel.Visible=Advanced && !Connect && NeedsSource;
        reveal.Visible=Advanced && !Connect && !NeedsSource;
        if(Advanced) {
            if(source.Items.Count>0 && !Path.IsPathRooted((string)source.Items[0])) {
                string empty=Mode!="install" && Mode!="build" ? "No existing source selected" : "New managed copy of "+mod.Text;
                if((string)source.Items[0]!=empty) source.Items[0]=empty;
            }
            bool remove=NeedsSource && Mode=="remove";
            keys[2].Text=Connect?"Discord":remove?"What stays":NeedsSource?"Required":"Full path";
            pathLabel.Text=remove?mod.Text+" and your other plugins":"A source folder containing package.json";
            paths.SetToolTip(reveal,NeedsSource?"":SourceFolder);
        }
        openLog.Visible=expanded && logFile!=null;
        openLog.Enabled=logFile!=null;
    }
    void PickSource() { Pick(source,"Choose a trusted source folder containing package.json."); }
    void PickDiscord() { Pick(discord,"Choose the Discord folder containing app-<version> folders."); }
    void Recover() {
        if(recovery!="source" && recovery!="discord") { Scan();return; }
        task.SelectedIndex=0;
        advancedMode.Checked=true;
        if(recovery=="discord") PickDiscord();
        else if(source.Items.Count>1) { source.Focus(); source.DroppedDown=true; }
        else PickSource();
    }
    static string[] RunningFolders(bool exact=false) {
        var folders=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(string name in new []{"Discord","DiscordCanary","DiscordPTB","DiscordDevelopment"}) {
            foreach(var p in Process.GetProcessesByName(name)) using(p) {
                try {
                    var version=Path.GetDirectoryName(p.MainModule.FileName);
                    folders.Add(!exact && Path.GetFileName(version).StartsWith("app-") ? Path.GetDirectoryName(version) : version);
                } catch(Exception) {
                    folders.Add(Path.Combine(Local,name));
                }
            }
        }
        return folders.ToArray();
    }
    bool Running() {
        return DiscordPath.Length!=0 && RunningFolders().Contains(DiscordPath.TrimEnd(Path.DirectorySeparatorChar),StringComparer.OrdinalIgnoreCase);
    }
    async void Check(bool detect) {
        if(busy) return;
        waiting=identified=false;
        plan="blocked"; recovery=""; progress.Visible=false; ClearSummary(); Changed();
        if(DiscordPath.Length==0) {
            recovery="discord"; Changed();
            State("Discord not found",true);
            advice.Text="Choose a Discord folder, or launch Discord once and rescan."; return;
        }
        advice.Text="Checking local tools and client files. No downloads or changes to Discord.";
        await Execute(true,detect);
    }
    void ShowPlan() {
        var line=log.Lines.LastOrDefault(x=>x.StartsWith("SWPLAN|"));
        var fields=(line??"").Split('|');
        recovery=""; identified=waiting=false;
        if((fields.Length!=6 && fields.Length!=7) || !mod.Items.Contains(fields[2])) {
            State("Setup check failed",true);
            advice.Text="Review Details, check that Git and Discord are installed and rescan.";
            plan="blocked"; ShowDetails(true); return;
        }
        selecting=true;
        try { mod.SelectedItem=fields[2]; Sources(); }
        finally { selecting=false; }
        if(fields[3].Length>0) foreach(string path in source.Items) {
            if(Path.GetFileName(path)==fields[3]) {source.SelectedItem=path;break;}
        }
        plan=fields[1];
        if(plan=="blocked" && fields.Length==7) recovery=fields[6];
        var version=fields[4].Replace("-stable","");
        bool known=plan!="blocked" && plan!="git" && plan!="prepare";
        identified=known && fields.Length==7 && fields[6]=="detected";
        Summary(version,known);
        bool blocked=plan=="blocked" || plan=="git";
        State(plan=="ready"?"StreamWindows is connected":plan=="git"?"Git required":
            plan=="blocked"?"Action needed":plan=="update"?"Update available":
            plan=="link"?"Connection required":plan=="rebuild"?"Rebuild required":"Install StreamWindows",
            blocked,plan=="ready");
        advice.Text=plan=="ready"?EnableHint():plan=="update"?"Setup will back up your build and keep your settings.":fields[5];
        if(!blocked && plan!="ready" && Running()) QuitNotice();
        log.Text="Setup check · "+mod.Text+" · "+plan+"\r\nPlugin build  "+fields[4]+
            "\r\nDiscord  "+DiscordPath+"\r\nSource  "+(known?SourceFolder:"Not selected");
        if(logFile!=null) log.AppendText("\r\nPrevious setup output is available in Open full log.");
    }
    string EnableHint() { return "Open Discord and enable StreamWindows in Settings → "+mod.Text+" → Plugins."; }
    void LaunchDiscord() {
        string channel=Path.GetFileName(DiscordPath);
        string updater=Path.Combine(DiscordPath,"Update.exe");
        if(!new []{"Discord","DiscordCanary","DiscordPTB","DiscordDevelopment"}.Contains(channel) ||
            !String.Equals(DiscordPath,Path.Combine(Local,channel),StringComparison.OrdinalIgnoreCase) || !File.Exists(updater)) {
            status.Text="Open Discord from your usual shortcut, then enable StreamWindows in Plugins.";return;
        }
        try { Process.Start(new ProcessStartInfo(updater,"--processStart "+channel+".exe"){UseShellExecute=false}); }
        catch(Exception ex) { status.Text=ex.Message; }
    }
    void Sources() {
        source.Items.Clear();
        string clients=Path.Combine(Home,"clients");
        try {
            if(Directory.Exists(clients)) foreach(string dir in Directory.GetDirectories(clients).OrderBy(x=>x)) {
                string name=Path.GetFileName(dir);
                if((name==mod.Text || name.StartsWith(mod.Text+"-")) && File.Exists(Path.Combine(dir,"package.json")))
                    source.Items.Add(dir);
            }
        } catch(Exception ex) { status.Text=ex.Message; }
        if(source.Items.Count==0) source.Items.Add("New managed copy of "+mod.Text);
        source.SelectedIndex=0;
    }
    // Discovery only. The worker validates the loader and its backup before use.
    static bool HasDiscordResources(string version) {
        string asar=Path.Combine(version,"resources","app.asar");
        return File.Exists(asar) || (Directory.Exists(asar) &&
            File.Exists(Path.Combine(asar,"package.json")) && File.Exists(Path.Combine(asar,"index.js")));
    }
    void Scan() {
        discord.Items.Clear();
        foreach(string channel in new []{"Discord","DiscordPTB","DiscordCanary","DiscordDevelopment"}) {
            var dir=Path.Combine(Local,channel);
            try {
                if(Directory.Exists(dir) && Directory.GetDirectories(dir,"app-*").Any(HasDiscordResources))
                    discord.Items.Add(dir);
            } catch(UnauthorizedAccessException) { continue; }
        }
        if(discord.Items.Count>0) discord.SelectedIndex=0;
        if(!Advanced) {Check(true);return;}
        ReviewTask();
    }
    void Pick(ComboBox box,string message) {
        using(var panel=new FolderBrowserDialog { Description=message,ShowNewFolderButton=false,SelectedPath=box==discord?Local:Home }) {
            if(panel.ShowDialog()!=DialogResult.OK) return;
            string path=panel.SelectedPath;
            if(box==discord && Path.GetFileName(path).StartsWith("app-")) path=Path.GetDirectoryName(path);
            if(!box.Items.Contains(path)) box.Items.Add(path);
            box.SelectedItem=path; ReviewTask();
        }
    }
    readonly Queue<string> pendingLog=new Queue<string>();
    void Line(string line) {
        if(line==null) return;
        lock(pendingLog) {
            pendingLog.Enqueue(line);
            if(pendingLog.Count==1) BeginInvoke(new Action(FlushLog));
        }
    }
    void FlushLog() {
        string[] batch;
        lock(pendingLog) { batch=pendingLog.ToArray(); pendingLog.Clear(); }
        if(busy && !probing) foreach(string line in batch) {
            if(line.StartsWith("SWPHASE|")) Phase(line.Substring(8));
        }
        if(batch.Contains("SWHELP|permission")) permissionHelp=true;
        batch=batch.Where(line=>!line.StartsWith("SWPHASE|") && !line.StartsWith("SWHELP|")).ToArray();
        if(batch.Length==0) return;
        string text=String.Join(Environment.NewLine,batch)+Environment.NewLine;
        if(log.TextLength>56000) log.Text=log.Text.Substring(log.TextLength-32000);
        log.AppendText(text);
        if(!probing) try { File.AppendAllText(logFile,text); }
        catch(IOException) { logIncomplete=true; }
        catch(UnauthorizedAccessException) { logIncomplete=true; }
    }
    Label StageText(string text,int x,int y,int width,Font font) {
        var label=new Label { Text=text,Font=font,UseMnemonic=false,AutoEllipsis=true,
            ForeColor=font==Font?Muted:Ink,BackColor=y>55?Surface:Paper,TextAlign=ContentAlignment.MiddleLeft };
        label.SetBounds(x,y+3,width,37);
        progress.Controls.Add(label);
        return label;
    }
    void DrawProgress(object sender,PaintEventArgs e) {
        var g=e.Graphics;
        DrawRows(g,new Rectangle(0,ScaleX(72),progress.Width,ScaleX(90)),2);
        for(int i=0;i<stageCount;i++) {
            int x=i*((progress.Width+ScaleX(10))/stageCount);
            using(var brush=new SolidBrush(i<currentStage?Good:i==currentStage?Indigo:Rule))
                g.FillRectangle(brush,x,ScaleX(11),(progress.Width+ScaleX(10))/stageCount-ScaleX(10),ScaleX(5));
            if(i<currentStage) IconLine(g,"check",x+ScaleX(8),stages[i].Top+stages[i].Height/2,Good);
        }
    }
    string[] Steps() {
        string action=Advanced?Mode:plan;
        if(action=="link") return new []{"Checks","Verify","Connect"};
        if(action=="restore") return new []{"Checks","Restore"};
        if(action=="prepare") return new []{"Checks","Setup","Connect"};
        return new []{"Checks","Build",Connect?"Connect":action=="client"?"Switch":"Verify"};
    }
    void SetBusy(bool active) {
        busy=active;
        PositionSummary();
        PositionStatus();
        foreach(var c in inputs) c.Enabled=!active;
        start.Visible=!active;
        working.Text=probing?"Checking…":"Working…";
        working.Visible=active;
        updates.Visible=!active;
        rescan.Visible=!active && !result && !waiting && (Advanced || start.Text!="Rescan");
        scanResult.Visible=expanded && result && !active && !waiting;
        sheet.Visible=!active || probing;
        progress.Visible=active && !probing;
        if(active && !probing) Phase("checks");
    }
    void PositionStage(int i) {
        int stride=(progress.Width+ScaleX(10))/stageCount;
        int inset=i<currentStage?ScaleX(21):0;
        stages[i].Left=i*stride+inset; stages[i].Width=stride-ScaleX(10)-inset;
    }
    void Phase(string phase) {
        string title,active;
        switch(phase) {
            case "runtime": title="Downloading Node.js"; active="Downloading…"; break;
            case "checks": title="Checking the selected installation"; active="Checking…"; break;
            case "download": title="Downloading "+mod.Text; active="Downloading…"; break;
            case "dependencies": title="Installing dependencies"; active="Installing…"; break;
            case "build": title="Building "+mod.Text; active="Building…"; break;
            case "verify": title="Verifying the desktop build"; active="Verifying…"; break;
            case "connect": title="Connecting "+mod.Text+" to Discord"; active="Connecting…"; break;
            case "switch": title="Activating the verified client"; active="Switching…"; break;
            case "restore": title="Checking and restoring the saved client"; active="Restoring…"; break;
            default: return;
        }
        var names=Steps();
        stageCount=names.Length;
        currentStage=phase=="checks" || phase=="runtime" ? 0 :
            phase=="connect" || phase=="switch" || phase=="restore" || (phase=="verify" && !Connect && Mode!="client") ? stageCount-1 : 1;
        for(int i=0;i<stages.Length;i++) {
            var label=stages[i];
            label.Visible=i<stageCount;
            if(i>=stageCount) continue;
            PositionStage(i);
            label.Text=i==currentStage?active:names[i];
            label.ForeColor=i<currentStage?Good:i==currentStage?Accent:Muted;
        }
        progress.Invalidate();
        progressBuild.Text=mod.Text+(Connect || Mode=="build" || Mode=="client"?" with StreamWindows 1.3.4":" · "+task.Text);
        progressKey.Text=Connect?"Discord":"Source";
        progressTarget.Text=Connect?Channel():Path.GetFileName(SourceFolder);
        working.Text=active;
        State(title);
        advice.Text=phase=="connect" ? "The build passed verification. Keep setup open until the connection is confirmed." :
            "Keep setup open until this operation finishes. You can follow the work in Details.";
    }
    async void Run(object sender, EventArgs e) {
        if(busy) return;
        // Recheck the same target. A retry must never start work on its own.
        if(waiting) { if(Advanced) ReviewTask(); else Check(false); return; }
        if(!Advanced) {
            if(plan=="ready") { LaunchDiscord();return; }
            if(plan=="git") { Open("https://git-scm.com/install/windows");return; }
            if(plan=="blocked") { Recover();return; }
        }
        if(NeedsSource) { PickSource(); return; }
        if(NeedsDiscord) { PickDiscord(); return; }
        if(Connect && DiscordPath=="") { Check(false); return; }
        if(MustQuit && Running()) { QuitNotice(); return; }
        string[] review=null;
        if(Advanced && Mode=="client") {
            await Execute(true,false,true);
            var line=log.Lines.LastOrDefault(x=>x.StartsWith("SWCLIENT|"));
            if(line==null || (review=line.Split('|')).Length!=4) {
                State("Could not review the update. See Details.",true); ShowDetails(true);return;
            }
            if(Running()) { QuitNotice(); return; }
        }
        string detail=(Advanced?Hints[task.SelectedIndex]:advice.Text)+"\n\nSource\n"+SourceFolder+(Connect?"\n\nDiscord may be modified at\n"+DiscordPath:"")+
            "\n\nSetup may download tools and run the selected project's scripts. Only continue with trusted source.";
        if(review!=null) {
            detail=(review[3]=="tested"?"Included in build checks.":"Warning: this client revision is unverified. StreamWindows may stop working.")+
                "\n\nCurrent: "+review[1]+"\nUpdate: "+review[2]+"\n\nOther user plugins are copied. Local changes to client code stay in the backup.\n\n"+detail;
        }
        if(MessageBox.Show(detail,start.Text+" - "+mod.Text,MessageBoxButtons.OKCancel,review!=null && review[3]!="tested"?MessageBoxIcon.Warning:MessageBoxIcon.Information)!=DialogResult.OK)return;
        await Execute(false,false,false,review);
    }
    async System.Threading.Tasks.Task Execute(bool check,bool detect,bool reviewOnly=false,string[] review=null) {
        probing=check;
        logIncomplete=permissionHelp=false;
        SetBusy(true);
        log.Clear();
        if(check) State("Checking setup…");
        int code=-1;
        try {
            if(!check) {
                string dir=Path.Combine(Home,"logs"); Directory.CreateDirectory(dir);
                logFile=Path.Combine(dir,"setup-"+Guid.NewGuid().ToString()+".log");
                File.WriteAllText(logFile,"");
                openLog.Enabled=true; openLog.Visible=expanded;
            }
            var info=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"cmd.exe"),"/d /c .\\Setup.cmd --desktop") {
                WorkingDirectory=RuntimeDir, UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardOutput=true,RedirectStandardError=true,RedirectStandardInput=true,
                StandardOutputEncoding=Encoding.UTF8, StandardErrorEncoding=Encoding.UTF8
            };
            if(!check) {
                var running=RunningFolders(true);
                if(MustQuit && Running()) { QuitNotice(); return; }
                info.EnvironmentVariables["SW_RUNNING"]=new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(running);
            }
            info.EnvironmentVariables["SW_CLIENT"]=mod.Text;
            info.EnvironmentVariables["SW_ACTION"]=check?"probe":Advanced?Mode:"auto";
            info.EnvironmentVariables["SW_DETECT"]=detect?"1":"0";
            info.EnvironmentVariables["SW_REVIEW"]=reviewOnly?"1":"0";
            info.EnvironmentVariables["SW_FROM"]=review==null?"":review[1];
            info.EnvironmentVariables["SW_REVISION"]=review==null?"":review[2];
            info.EnvironmentVariables["SW_PLAN"]=plan;
            info.EnvironmentVariables["SW_SOURCE"]=SourcePath;
            info.EnvironmentVariables["SW_DISCORD"]=DiscordPath;
            using(var p=new Process{StartInfo=info}) {
                p.OutputDataReceived+=(s,a)=>Line(a.Data); p.ErrorDataReceived+=(s,a)=>Line(a.Data);
                p.Start(); p.StandardInput.Close(); p.BeginOutputReadLine(); p.BeginErrorReadLine();
                await System.Threading.Tasks.Task.Run(()=>p.WaitForExit());
                FlushLog();
                code=p.ExitCode;
            }
            if(check) {if(!reviewOnly)ShowPlan();return;}
            Finished(code);
        } catch(Exception ex) {
            State("Could not start setup",true); log.AppendText(ex.Message); ShowDetails(true);
            if(!Advanced) {plan="blocked"; recovery=""; advice.Text="Review Details and rescan.";}
        }
        finally {
            SetBusy(false);
            progress.Visible=false; probing=false; Changed();
        }
    }
    void Finished(int code) {
        if(SourcePath=="") {
            string folder=SourceFolder;
            Sources();
            if(source.Items.Contains(folder)) source.SelectedItem=folder;
        }
        recovery=""; waiting=false;
        if(code==20 || code==21) {
            // Keep the full worker output if the log could not be saved.
            if(code==21 && !logIncomplete && File.Exists(logFile)) {
                log.Text="Checked the selected installation.\r\n\r\nVerified the "+mod.Text+" desktop build.\r\n\r\n"+
                    "Connection verification failed. "+(permissionHelp?"Check folder permissions.":"See the full log for details.");
            }
            task.SelectedIndex=code==20?0:1; plan=code==20?"rebuild":"link";
            advice.Text=code==20?"Rebuild the desktop client before reconnecting.":
                "StreamWindows 1.3.4 passed the build check. Retry the connection without rebuilding.";
            if(!Advanced) {
                Summary("1.3.4",true,code==21);
                if(code==20) values[0].Set("Build missing or incomplete");
            }
        } else if(code==0) {
            if(!Advanced) { plan="ready"; Summary("1.3.4",true); }
            advice.Text=Connect ? EnableHint() :
                Mode=="build" ? "Build verified. Restart Discord if it uses this source." :
                Mode=="remove" ? "StreamWindows was removed from this build. Your other plugins remain in place." :
                "Restart Discord to use this build.";
        } else {
            if(!Advanced) { plan="blocked"; identified=false; ClearSummary(); }
            advice.Text=log.Lines.LastOrDefault(x=>x.StartsWith("Next step: ")) ?? "Review Details, correct the issue and rescan.";
        }
        State(code==0 ? (Advanced?"Finished · "+task.Text:"StreamWindows is connected") :
            code==20 ? "Rebuild required" : code==21 ? "Finish connecting Discord" : "Setup stopped · Review Details",
            code!=0,code==0);
        Changed();
        if(code!=0) ShowDetails(true);
    }
    [STAThread] static int Main(string[] args) {
        bool smoke=args.Contains("--smoke-test");
        // .NET Framework defaults to protocols GitHub no longer accepts.
        System.Net.ServicePointManager.SecurityProtocol|=System.Net.SecurityProtocolType.Tls12;
        try {
            PrepareFiles();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using(var icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath))
            using(var form=new Installer(smoke)) {
                if(icon==null) throw new InvalidDataException("Missing installer icon");
                form.Icon=icon;
                if(smoke) return form.task.Items.Count==7 && form.source.Items.Count>0 ? 0 : 1;
                Application.Run(form);
            }
            return 0;
        } catch(Exception ex) {
            if(!smoke) MessageBox.Show(ex.Message,"StreamWindows Installer", MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(ex.Message);
            return 1;
        } finally { Cleanup(); }
    }
}
