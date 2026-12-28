// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Text;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

[assembly: System.Reflection.AssemblyVersion("1.2.0.0")]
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
    static readonly string[] Tasks = { "Install or update", "Repair connection", "Build only", "Remove plugin", "Restore 0.3.0", "Update client", "Restore previous" };
    static readonly string[] Hints = {
        "Build from source. Connect Discord only if it isn't already using this build.",
        "Connect a verified existing build without reinstalling dependencies or rebuilding.",
        "Rebuild without applying to Discord. An already connected build will update.",
        "Remove StreamWindows from this build. Other plugins and the client mod stay in place.",
        "Rebuild from a verified 0.3.0 backup. Requires an existing 1.2.0 installation.",
        "Check the latest client code and build separately. The current managed build is saved.",
        "Restore the full build saved before the last client update. Keep the replaced files."
    };
    readonly ComboBox mod, task, source, discord;
    readonly Label status, advice, detected, pathLabel, working, modeLabel;
    readonly Label[] keys=new Label[3], values=new Label[3];
    readonly TextBox log;
    readonly Button start, locate, choose, rescan, details, openLog, git, showApp, showSource, copySource;
    readonly Label history;
    readonly ToolTip paths=new ToolTip();
    readonly Font headline=new Font("Segoe UI",17,FontStyle.Bold);
    readonly Font valueFont=new Font("Segoe UI",10,FontStyle.Bold);
    readonly RadioButton standardMode, advancedMode;
    readonly Panel sheet;
    readonly ProgressBar progress;
    readonly List<Control> inputs = new List<Control>();
    readonly Control[] advancedViews;
    bool expanded, dark, probing, selecting, busy, waiting, identified;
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
        if(leaf.Length>44) leaf=leaf.Substring(0,19)+"…"+leaf.Substring(leaf.Length-24);
        return prefix+leaf+"    ·    "+Path.GetPathRoot(path)+"…";
    }

    T Add<T>(T c,int x,int y,int w,int h) where T:Control {
        c.SetBounds(x,y,w,h); Controls.Add(c); return c;
    }
    Label TextLine(string title,int x,int y,int w,int h,bool strong=false) {
        return Add(new Label {Text=title,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false,AutoEllipsis=true,
            BackColor=Color.Transparent,ForeColor=strong? Color.FromArgb(28,43,66): Color.FromArgb(65,79,99),
            Font=strong ? valueFont : Font},x,y,w,h);
    }
    ComboBox SelectBox(string name,int y,int width,bool folder=false) {
        var c=Add(new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName=name,
            DropDownWidth=folder?620:width,FormattingEnabled=folder},162,y,width,30);
        if(folder) {
            c.Format+=delegate(object sender,ListControlConvertEventArgs e) { e.Value=ShortPath((string)e.ListItem,c); };
            c.SelectedIndexChanged+=delegate { paths.SetToolTip(c,c.SelectedItem as string); };
        }
        inputs.Add(c); return c;
    }
    RadioButton ModeButton(string title,int x) {
        var button=Add(new RadioButton{Text=title,Appearance=Appearance.Button,FlatStyle=FlatStyle.Flat,
            TextAlign=ContentAlignment.MiddleCenter,UseVisualStyleBackColor=false},x,26,100,34);
        button.FlatAppearance.BorderSize=1;
        inputs.Add(button);
        return button;
    }
    Button Btn(string name,int x,int y,int w,EventHandler click,bool disable=true) {
        var b=Add(new Button {Text=name,FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(239,241,248),
            ForeColor=Color.FromArgb(40,51,77),UseVisualStyleBackColor=false},x,y,w,34);
        b.FlatAppearance.BorderSize=0;
        b.Click+=click;
        if(disable) inputs.Add(b);
        return b;
    }
    Installer(bool smoke) {
        Text="StreamWindows Installer"; StartPosition=FormStartPosition.CenterScreen;
        FormBorderStyle=FormBorderStyle.FixedSingle; MaximizeBox=false;
        Font=new Font("Segoe UI",10); BackColor=Color.White;
        AutoScaleDimensions=new SizeF(96,96); AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(710,660);
        using(var logo=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath)) {
            if(logo!=null) Add(new PictureBox{Image=logo.ToBitmap(),SizeMode=PictureBoxSizeMode.Zoom},29,20,42,42);
        }
        TextLine("StreamWindows",84,13,360,33,true).Font=headline;
        TextLine("Installer   ·   v1.2.0",86,46,330,23);
        standardMode=ModeButton("Standard",480);
        advancedMode=ModeButton("Advanced",580);
        standardMode.Checked=true;
        modeLabel=TextLine("",480,26,200,34,true);
        modeLabel.TextAlign=ContentAlignment.MiddleRight;
        modeLabel.Visible=false;
        status=TextLine("",28,92,654,37,true);
        status.Font=headline;
        advice=TextLine("",29,129,652,44);

        // The two modes share the same four rows, including the client selector.
        TextLine("Client",45,179,110,40);
        mod=SelectBox("Client",186,175);
        mod.Items.AddRange(new object[]{"Vencord","Equicord"}); mod.SelectedIndex=0;
        detected=TextLine("Detected",375,179,164,40,true);
        rescan=Btn("Rescan",558,182,105,delegate { Scan(); });
        for(int i=0;i<3;i++) {
            keys[i]=TextLine("",45,223+44*i,110,40);
            values[i]=TextLine("",162,223+44*i,490,40,true);
        }
        showApp=Btn("Show path",558,270,105,delegate { ShowPath("Discord",DiscordPath); },false);
        showSource=Btn("Show path",558,314,105,delegate { ShowPath("Source",SourceFolder); },false);
        int before=Controls.Count;
        task=SelectBox("Action",230,265); task.Items.AddRange(Tasks); task.SelectedIndex=0;
        source=SelectBox("Source",274,385,true);
        choose=Btn("Choose…",558,270,105,delegate { PickSource(); });
        discord=SelectBox("Discord",318,385,true);
        locate=Btn("Locate…",558,314,105,delegate { PickDiscord(); });
        copySource=Btn("Copy path",558,314,105,delegate { CopyPath(SourceFolder); },false);
        pathLabel=TextLine("",162,311,386,40);
        advancedViews=Controls.Cast<Control>().Skip(before).ToArray();
        sheet=Add(new Panel(),30,177,650,176);
        sheet.SendToBack();
        progress=Add(new ProgressBar{Style=ProgressBarStyle.Marquee,Visible=false},30,361,650,6);
        details=Btn("Details  ▸",30,385,104,delegate { ShowDetails(!expanded); },false);
        Btn("Check for updates",144,385,168,CheckUpdates,false);
        start=Btn("Continue",459,385,221,Run);
        start.BackColor=Color.FromArgb(73,79,195); start.ForeColor=Color.White;
        working=TextLine("",459,385,221,34,true);
        working.TextAlign=ContentAlignment.MiddleCenter;
        working.Visible=false;
        AcceptButton=start;

        history=TextLine("Setup history",30,435,295,34,true);
        git=Btn("Get Git",422,435,110,delegate { Open("https://git-scm.com/install/windows"); },false);
        openLog=Btn("Open full log",541,435,139,delegate { if(logFile!=null) Open(logFile); },false);
        log=Add(new TextBox{Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,BackColor=Color.FromArgb(245,247,251),
            ForeColor=Color.FromArgb(34,49,72),Font=new Font("Consolas",9),AccessibleName="Setup history",
            Text="Logs stay on this PC."},30,479,650,132);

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
        Disposed+=delegate { paths.Dispose(); headline.Dispose(); valueFont.Dispose(); };
        FormClosing+=delegate(object sender,FormClosingEventArgs e) { if(busy) {e.Cancel=true; status.Text="Wait for the current operation to finish."; } };
        Sources(); ApplyTheme(); DisplayMode(); Changed(); ShowDetails(false);
        if (!smoke) Shown+=delegate { Scan(); };
        else SmokeTest();
    }
    void SmokeTest() {
        if(!ReleaseMessage("v1.10.0").Contains("available") || !ReleaseMessage("v1.2.0").Contains("No newer"))
            throw new InvalidOperationException("Version comparison failed.");
        advancedMode.Checked=true;
        if(!Advanced || !advancedViews.Contains(task) || !advancedViews.Contains(locate)) throw new InvalidOperationException("Advanced controls missing.");
        source.Items.Clear(); source.Items.Add("New managed copy of Vencord"); source.SelectedIndex=0;
        foreach(int i in new []{1,3,4,5,6}) {
            task.SelectedIndex=i; ReviewTask();
            if(!NeedsSource || start.Text!="Choose source…" || !((string)source.SelectedItem).Contains("existing")) throw new InvalidOperationException("Missing source action.");
        }
        task.SelectedIndex=2;
        if(!((string)source.SelectedItem).Contains("New managed") || locate.Enabled || discord.Enabled || !advice.Text.Contains("already connected") || !start.Text.StartsWith("Build only"))
            throw new InvalidOperationException("Build only controls are inconsistent.");
        string parent=Path.Combine(RuntimeDir,new string('x',72));
        string first=Path.Combine(parent,"alpha","Vencord"), second=Path.Combine(parent,"beta","Vencord");
        source.Items.Add(first); source.Items.Add(second); source.SelectedItem=second;
        if(source.GetItemText(first)==source.GetItemText(second) || SourcePath!=second) throw new InvalidOperationException("Source ambiguity.");
        task.SelectedIndex=1;
        if(start.Text!="Locate Discord…") throw new InvalidOperationException("Missing location action.");
        discord.Items.Add(Path.Combine(RuntimeDir,"Discord")); discord.SelectedIndex=0; ReviewTask();
        if(!locate.Enabled || !discord.Enabled || !start.Text.StartsWith("Repair")) throw new InvalidOperationException("Repair controls missing.");
        QuitNotice();
        Run(start,EventArgs.Empty);
        if(waiting || busy || SourcePath!=second || !start.Text.StartsWith("Repair"))
            throw new InvalidOperationException("Check again must preserve the target and wait for confirmation.");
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
        if(!identified || !values[0].Text.Contains("1.1.4") || values[0].Text.Contains("-stable") ||
            !log.Text.Contains("1.1.4-stable")) throw new InvalidOperationException("Update summary.");
        QuitNotice();
        if(!waiting || start.Text!="Check again") throw new InvalidOperationException("Quit action.");
        log.Text="SWPLAN|ready|Equicord|Equicord|1.2.0|Open Discord.";
        ShowPlan(); Changed();
        if(start.Text!="Open Discord" || !values[2].Text.Contains("Ctrl + Alt + M") || !advice.Text.Contains("Equicord") || expanded)
            throw new InvalidOperationException("Connected summary.");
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
        if(start.Text!="Repair connection" || !log.Text.Contains("failed") || !values[0].Text.Contains("Verified") ||
            !values[1].Text.Contains("unconfirmed") || Steps().Contains("→   Build")) throw new InvalidOperationException("Lost repair context.");
        if(!expanded || ClientSize.Height<=compact) throw new InvalidOperationException("History did not expand.");
        Finished(20);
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
        return latest>new Version("1.2.0") ? "StreamWindows "+tag+" is available." :
            "No newer stable release found. This installer includes v1.2.0.";
    }
    async void CheckUpdates(object sender,EventArgs e) {
        var button=(Button)sender;
        button.Enabled=false; button.Text="Checking GitHub...";
        string result;
        try {
            using(var http=new System.Net.Http.HttpClient()) {
                http.Timeout=TimeSpan.FromSeconds(8);
                http.DefaultRequestHeaders.UserAgent.ParseAdd("StreamWindows/1.2.0");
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
    void ApplyTheme() {
        if(SystemInformation.HighContrast) {
            sheet.BackColor=BackColor=SystemColors.Window;
            standardMode.FlatStyle=advancedMode.FlatStyle=FlatStyle.System;
            foreach(Control c in Controls) {
                c.ForeColor=SystemColors.WindowText;
                if(c is TextBox || c is Button || c is ComboBox) c.BackColor=SystemColors.Window;
            }
            return;
        }
        try {
            object light=Microsoft.Win32.Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1);
            dark=Object.Equals(light,0);
        } catch(System.Security.SecurityException) { dark=false; }
        var surface=dark ? Color.FromArgb(35,38,58) : Color.FromArgb(245,247,251);
        var rule=dark ? Color.FromArgb(60,65,93) : Color.FromArgb(220,225,237);
        var accent=dark ? Color.FromArgb(188,193,255) : Color.FromArgb(68,70,175);
        if(dark) BackColor=Color.FromArgb(25,27,42);
        sheet.BackColor=surface;
        sheet.Paint+=delegate(object sender,PaintEventArgs e) {
            using(var pen=new Pen(rule)) {
                for(int i=1;i<=3;i++) e.Graphics.DrawLine(pen,12,i*sheet.Height/4,sheet.Width-12,i*sheet.Height/4);
                e.Graphics.DrawRectangle(pen,0,0,sheet.Width-1,sheet.Height-1);
            }
        };
        Paint+=delegate(object sender,PaintEventArgs e) {
            using(var pen=new Pen(rule)) {
                int y=progress.Bottom+4;
                e.Graphics.DrawLine(pen,sheet.Left,y,sheet.Right,y);
                y=status.Top-10;
                e.Graphics.DrawLine(pen,sheet.Left,y,sheet.Right,y);
            }
        };
        foreach(Control c in Controls) {
            if(c is Label) {
                if(c.Top>=sheet.Top && c.Top<sheet.Bottom) c.BackColor=surface;
                if(dark) c.ForeColor=c.Font.Bold?Color.White:Color.FromArgb(192,198,220);
            }
            if(dark && (c is TextBox || c is Button || c is ComboBox)) {
                c.BackColor=Color.FromArgb(44,48,70);
                c.ForeColor=Color.White;
                if(c is ComboBox) ((ComboBox)c).FlatStyle=FlatStyle.Flat;
            }
        }
        foreach(var button in new []{rescan,showApp,showSource,locate,copySource,details}) {
            button.ForeColor=accent;
            button.BackColor=button==details ? BackColor : surface;
        }
        foreach(var mode in new []{standardMode,advancedMode}) {
            mode.FlatAppearance.BorderColor=rule;
            mode.BackColor=surface;
            mode.ForeColor=dark ? Color.White : Color.FromArgb(28,43,66);
            mode.FlatAppearance.CheckedBackColor=dark ? Color.FromArgb(67,70,122) : Color.FromArgb(224,226,255);
        }
        detected.ForeColor=accent;
        start.BackColor=dark?Color.FromArgb(87,89,211):Color.FromArgb(73,79,195);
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
        foreach(var label in keys.Concat(values)) label.Text="";
        showSource.Visible=showApp.Visible=detected.Visible=false;
    }
    void Summary(string version,bool known,bool repair=false) {
        string channel=Path.GetFileName(DiscordPath);
        if(channel=="Discord") channel="Discord Stable";
        if(channel=="DiscordPTB") channel="Discord PTB";
        if(channel=="DiscordCanary") channel="Discord Canary";
        if(channel=="DiscordDevelopment") channel="Discord Development";
        bool ready=plan=="ready";
        keys[0].Text=repair?"Build":"Plugin";
        values[0].Text=repair ? mod.Text+" with StreamWindows 1.2.0   ·   Verified" :
            ready ? "StreamWindows "+version+"   ·   Connected" :
            version=="None" ? "StreamWindows 1.2.0   ·   New installation" :
            version=="Unknown" ? "Installed version unknown   ·   Installer includes 1.2.0" :
            version=="1.2.0" ? "StreamWindows 1.2.0" : version+"   →   1.2.0     ·     Included in this installer";
        keys[1].Text="Discord"; values[1].Text=channel+(repair?"   ·   Connection unconfirmed":"");
        keys[2].Text=ready?"Manager":"Source";
        values[2].Text=ready ? "Ctrl + Alt + M   ·   Default shortcut after enabling" :
            !known ? "Not selected" : SourcePath=="" ? "New "+mod.Text+" folder   ·   Managed by StreamWindows" :
            Path.GetFileName(SourcePath)+"   ·   Managed";
        values[1].Width=values[2].Width=showApp.Left-values[1].Left-6;
        showApp.Visible=DiscordPath!="";
        showSource.Visible=known && !ready;
        paths.SetToolTip(showApp,DiscordPath); paths.SetToolTip(showSource,known ? SourceFolder : "");
    }
    void ModeColors() {
        if(SystemInformation.HighContrast) return;
        foreach(var button in new []{standardMode,advancedMode})
            button.FlatAppearance.BorderColor=button.Checked ? (dark ? Color.FromArgb(170,177,255) : Color.FromArgb(80,81,200)) : sheet.BackColor;
    }
    void ShowDetails(bool visible) {
        expanded=visible;
        history.Visible=log.Visible=visible;
        openLog.Visible=visible && logFile!=null;
        openLog.Enabled=logFile!=null;
        git.Visible=visible && Advanced && plan=="git";
        details.Text=visible?"Details  ▾":"Details  ▸";
        // Use the scaled controls as anchors. Never hide the primary action below the log.
        int margin=start.Height*2/3;
        int available=Screen.FromControl(this).WorkingArea.Height-(Height-ClientSize.Height);
        log.Height=Math.Max(2*start.Height,Math.Min(4*start.Height,available-log.Top-margin));
        ClientSize=new Size(ClientSize.Width,(visible?log.Bottom:start.Bottom)+margin);
        if(Visible && Bounds.Bottom>Screen.FromControl(this).WorkingArea.Bottom)
            Top=Math.Max(Screen.FromControl(this).WorkingArea.Top,Screen.FromControl(this).WorkingArea.Bottom-Height);
    }
    void State(string title,bool warning=false,bool success=false) {
        status.Font=headline;
        status.Text=(warning?"⚠  ":success?"✓  ":"")+title;
        status.ForeColor=SystemInformation.HighContrast?SystemColors.WindowText:
            warning?(dark?Color.FromArgb(255,199,107):Color.FromArgb(141,74,0)):
            success?(dark?Color.FromArgb(129,238,214):Color.FromArgb(14,110,78)):history.ForeColor;
    }
    void ReviewTask() {
        if(!Advanced || busy) return;
        progress.Visible=false;
        waiting=MustQuit && !NeedsSource && !NeedsDiscord && Running();
        Changed();
        if(NeedsSource) {
            State("Choose an existing build",true);
            advice.Text=Mode=="remove" ? "Choose the "+mod.Text+" folder that contains the plugin you want to remove." :
                Mode=="link" ? "Choose the verified "+mod.Text+" build you want to connect to Discord." :
                Mode=="rollback" ? "Choose the "+mod.Text+" folder with StreamWindows 1.2.0 and a saved 0.3.0 copy." :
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
        State("Quit Discord to continue",true);
        advice.Text="Right-click Discord in the Windows tray and choose Quit Discord. Then check again.";
        Changed();
    }
    void Changed() {
        ModeColors();
        detected.Visible=!Advanced && identified;
        if(waiting) start.Text="Check again";
        else if(Advanced) start.Text=NeedsSource?"Choose source…":NeedsDiscord?"Locate Discord…":task.Text+"…";
        else switch(plan) {
            case "install": start.Text="Install StreamWindows"; break;
            case "update": start.Text="Update to 1.2.0"; break;
            case "link": start.Text="Repair connection"; break;
            case "rebuild": start.Text="Rebuild and repair"; break;
            case "prepare": start.Text="Prepare and install"; break;
            case "ready": start.Text="Open Discord"; break;
            case "git": start.Text="Get Git"; break;
            default: start.Text=recovery=="source"?"Choose source…":recovery=="discord"?"Locate Discord…":"Rescan"; break;
        }
        rescan.Visible=!waiting && (Advanced || start.Text!="Rescan");
        git.Visible=expanded && Advanced && plan=="git";
        discord.Enabled=locate.Enabled=Connect && !busy;
        discord.Visible=Advanced && Connect;
        locate.Visible=Advanced && Connect && !NeedsDiscord;
        choose.Visible=Advanced && !NeedsSource;
        copySource.Visible=Advanced && !Connect && !NeedsSource;
        pathLabel.Visible=Advanced && !Connect;
        if(Advanced) {
            if(SourcePath=="" && source.SelectedIndex>=0) {
                string empty=NeedsSource ? "No existing source selected" : "New managed copy of "+mod.Text;
                if((string)source.SelectedItem!=empty) source.Items[source.SelectedIndex]=empty;
            }
            keys[2].Text=Connect?"Discord":NeedsSource?"Required":"Full path";
            pathLabel.Text=NeedsSource?"A source folder containing package.json":SourceFolder;
            paths.SetToolTip(pathLabel,NeedsSource?"":SourceFolder);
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
            plan=="blocked"?"Action needed":plan=="update"?"Update StreamWindows":
            plan=="link"?"Connection required":plan=="rebuild"?"Rebuild required":"Install StreamWindows",
            blocked,plan=="ready");
        advice.Text=plan=="ready"?EnableHint():fields[5];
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
        batch=batch.Where(line=>!line.StartsWith("SWPHASE|") && !line.StartsWith("SWHELP|")).ToArray();
        if(batch.Length==0) return;
        string text=String.Join(Environment.NewLine,batch)+Environment.NewLine;
        if(log.TextLength>56000) log.Text=log.Text.Substring(log.TextLength-32000);
        log.AppendText(text);
        if(!probing) try { File.AppendAllText(logFile,text); } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    void SetBusy(bool active) {
        busy=active;
        foreach(var c in inputs) c.Enabled=!active;
        standardMode.Visible=advancedMode.Visible=!active;
        modeLabel.Text=Advanced?"Advanced setup":"Standard setup";
        modeLabel.Visible=active;
        start.Visible=!active;
        working.Text=probing?"Checking…":"Working…";
        working.Visible=active;
        rescan.Visible=!active && !waiting && (Advanced || start.Text!="Rescan");
        if(dark) {
            foreach(var box in new []{mod,task,source,discord})
                box.BackColor=active ? Color.FromArgb(220,224,242) : Color.FromArgb(44,48,70);
        }
    }
    void Phase(string phase) {
        string title;
        switch(phase) {
            case "runtime": title="Downloading Node.js"; break;
            case "checks": title="Checking the selected installation"; break;
            case "download": title="Downloading "+mod.Text; break;
            case "dependencies": title="Installing dependencies"; break;
            case "build": title="Building "+mod.Text; break;
            case "verify": title="Verifying the desktop build"; break;
            case "connect": title="Connecting "+mod.Text+" to Discord"; break;
            case "switch": title="Activating the verified client"; break;
            case "restore": title="Checking and restoring the saved client"; break;
            default: return;
        }
        State(title+"…");
        if(phase=="connect") advice.Text="The build passed verification. Keep setup open until the connection is confirmed.";
    }
    string Steps() {
        string action=Advanced?Mode:plan;
        if(action=="link") return "Checks   →   Verify build   →   Connect";
        if(action=="restore") return "Checks   →   Verify backup   →   Restore";
        if(action=="client") return "Checks   →   Download   →   Build   →   Verify   →   Switch";
        if(action=="prepare") return "Prepare tools and check the selected installation before continuing.";
        return "Checks   →   Build   →   Verify"+(Connect?"   →   Connect":"");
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
        SetBusy(true);
        progress.Visible=!check; log.Clear();
        State(check?"Checking setup…":"Checking tools…");
        if(!check) advice.Text=Steps();
        int code=-1;
        try {
            if(!check) {
                string dir=Path.Combine(Home,"logs"); Directory.CreateDirectory(dir);
                logFile=Path.Combine(dir,"setup-"+Guid.NewGuid().ToString()+".log");
                File.WriteAllText(logFile,"");
                openLog.Enabled=true; openLog.Visible=expanded;
            }
            var info=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"cmd.exe"),"/d /c Setup.cmd --desktop") {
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
            task.SelectedIndex=code==20?0:1; plan=code==20?"rebuild":"link";
            advice.Text=code==20?"Rebuild the desktop client before reconnecting.":
                "StreamWindows 1.2.0 passed the build check. Retry the connection without rebuilding.";
            if(!Advanced) {
                Summary("1.2.0",true,code==21);
                if(code==20) values[0].Text="Build missing or incomplete";
            }
        } else if(code==0) {
            if(!Advanced) { plan="ready"; Summary("1.2.0",true); }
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
