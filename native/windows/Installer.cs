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
    readonly Label status, hint;
    readonly TextBox log;
    readonly Button start, locate, rescan, details, openLog, git;
    readonly Label history, unusedDiscord;
    readonly ToolTip paths=new ToolTip();
    readonly Font headline=new Font("Segoe UI",15,FontStyle.Bold);
    bool expanded, dark;
    string recovery="";
    readonly ProgressBar progress;
    readonly List<Control> inputs = new List<Control>();
    readonly ComboBox viewMode;
    readonly Label summary,advice;
    readonly Control[] advancedViews;
    string plan="blocked";
    bool probing, selecting;
    bool Advanced { get { return viewMode.SelectedIndex==1; } }
    string logFile;
    bool busy;
    string Mode { get { return Modes[task.SelectedIndex]; } }
    bool Connect { get { return !Advanced || Mode == "install" || Mode == "link"; } }
    string SourcePath { get { return source.Text.StartsWith("New managed copy") ? "" : source.Text; } }

    T Add<T>(T c,int x,int y,int w,int h) where T:Control {
        c.SetBounds(x,y,w,h); Controls.Add(c); return c;
    }
    Label TextLine(string title,int x,int y,int w,int h,bool strong=false) {
        return Add(new Label {Text=title,TextAlign=ContentAlignment.MiddleLeft,
            ForeColor=strong? Color.FromArgb(28,43,66): Color.FromArgb(65,79,99),
            Font=new Font("Segoe UI",10,strong? FontStyle.Bold:FontStyle.Regular)},x,y,w,h);
    }
    ComboBox SelectBox(string name,int y,int width) {
        TextLine(name,28,y,98,30,true);
        var c=Add(new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName=name,
            DropDownWidth=605},130,y,width,30);
        inputs.Add(c); return c;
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
        ClientSize=new Size(704,663);
        using(var logo=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath)) {
            if(logo!=null) Add(new PictureBox{Image=logo.ToBitmap(),SizeMode=PictureBoxSizeMode.Zoom},29,23,52,52);
        }
        viewMode=Add(new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="Setup mode"},506,32,167,32);
        viewMode.Items.AddRange(new object[]{"Standard","Advanced"}); viewMode.SelectedIndex=0;
        inputs.Add(viewMode);
        TextLine("StreamWindows",95,13,395,43,true).Font=new Font("Segoe UI",21,FontStyle.Bold);
        TextLine("Installer and plugin   ·   v1.2.0",98,56,393,25);
        Add(new Panel{BackColor=Color.FromArgb(102,108,220)},30,94,644,2);
        mod=SelectBox("Client",117,240); mod.Items.AddRange(new object[]{"Vencord","Equicord"}); mod.SelectedIndex=0;
        rescan=Btn("Rescan",565,113,109,delegate { Scan(); });
        int before=Controls.Count;
        task=SelectBox("Action",160,240); task.Items.AddRange(Tasks); task.SelectedIndex=0;
        hint=TextLine("",130,190,545,43);
        source=SelectBox("Source",242,427);
        Btn("Choose…",565,238,109,delegate { PickSource(); });
        discord=SelectBox("Discord",286,427);
        locate=Btn("Locate…",565,282,109,delegate { PickDiscord(); });
        unusedDiscord=TextLine("",130,284,545,32);
        advancedViews=Controls.Cast<Control>().Skip(before).ToArray();

        status=TextLine("",28,156,646,41,true);
        advice=TextLine("",29,197,644,51);
        summary=TextLine("",29,251,644,94);
        summary.AutoEllipsis=true;
        progress=Add(new ProgressBar{Minimum=0,Maximum=100,Visible=false},30,362,644,5);
        details=Btn("Details  ▸",30,382,104,delegate { ShowDetails(!expanded); },false);
        Btn("Check for updates",144,382,176,CheckUpdates,false);
        start=Btn("Continue",453,382,221,Run);
        start.BackColor=Color.FromArgb(73,79,195); start.ForeColor=Color.White;
        AcceptButton=start;

        history=TextLine("Setup history",30,435,295,34,true);
        git=Btn("Get Git",422,435,110,delegate { Open("https://git-scm.com/install/windows"); },false);
        openLog=Btn("Open full log",541,435,133,delegate { if(logFile!=null) Open(logFile); },false);
        log=Add(new TextBox{Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,BackColor=Color.FromArgb(245,247,251),
            ForeColor=Color.FromArgb(34,49,72),Font=new Font("Consolas",9),AccessibleName="Setup history",
            Text="Logs stay on this PC."},30,479,644,132);

        viewMode.SelectedIndexChanged+=delegate {
            DisplayMode();
            if(!Advanced) { Sources(); if(!smoke) Check(false); }
            else ReviewTask();
        };
        mod.SelectedIndexChanged+=delegate {
            if(selecting) return;
            Sources(); if(!Advanced) Check(false); else ReviewTask();
        };
        task.SelectedIndexChanged+=delegate { ReviewTask(); };
        source.SelectedIndexChanged+=delegate { paths.SetToolTip(source,source.Text); };
        discord.SelectedIndexChanged+=delegate { paths.SetToolTip(discord,discord.Text); };
        source.SelectionChangeCommitted+=delegate { ReviewTask(); };
        discord.SelectionChangeCommitted+=delegate { ReviewTask(); };
        Disposed+=delegate { paths.Dispose(); headline.Dispose(); };
        FormClosing+=delegate(object sender,FormClosingEventArgs e) { if(busy) {e.Cancel=true; status.Text="Wait for the current operation to finish."; } };
        Sources(); ApplyTheme(); DisplayMode(); Changed(); ShowDetails(false);
        if (!smoke) Shown+=delegate { Scan(); };
        else {
            viewMode.SelectedIndex=1;
            if(!ReleaseMessage("v1.10.0").Contains("available") || !ReleaseMessage("v1.2.0").Contains("No newer"))
                throw new InvalidOperationException("Version comparison failed.");
            if(!Advanced || advancedViews.Length<8) throw new InvalidOperationException("Advanced controls missing.");
            task.SelectedIndex=2;
            if(locate.Enabled || discord.Enabled || !unusedDiscord.Text.Contains("Build only") || !hint.Text.Contains("already connected") || !start.Text.StartsWith("Build only"))
                throw new InvalidOperationException("Build only controls are inconsistent.");
            task.SelectedIndex=1;
            if(!locate.Enabled || !discord.Enabled || unusedDiscord.Text.Length!=0 || !start.Text.StartsWith("Repair")) throw new InvalidOperationException("Repair controls missing.");
            task.SelectedIndex=6;
            if(locate.Enabled || discord.Enabled || !start.Text.StartsWith("Restore previous")) throw new InvalidOperationException("Restore selection failed.");
            viewMode.SelectedIndex=0;
            if(!Connect) throw new InvalidOperationException("Standard mode lost the Discord check.");
            foreach(var pair in new []{"source|Choose source…","discord|Locate Discord…","rescan|Rescan"}) {
                var test=pair.Split('|');
                log.Text="SWPLAN|blocked|Equicord||Unknown|Arbitrary message|"+test[0];
                ShowPlan(); Changed();
                if(start.Text!=test[1]) throw new InvalidOperationException("Wrong recovery.");
            }
            log.Text="SWPLAN|ready|Equicord|Equicord|1.1.4-stable|Open Discord and enable StreamWindows in Plugins.";
            ShowPlan(); Changed();
            if(!summary.Text.Contains("Installed  1.1.4 ") || summary.Text.Contains("-stable") ||
                !log.Text.Contains("1.1.4-stable") || start.Text!="Open Discord" || expanded)
                throw new InvalidOperationException("Connected summary is inconsistent.");
            int compact=ClientSize.Height;
            log.Text="SWPLAN|git|Vencord||Unknown|Install Git for Windows.";
            ShowPlan(); Changed();
            if(start.Text!="Get Git") throw new InvalidOperationException("Missing Git recovery.");
            log.Text="A repair failed.";
            Finished(21);
            if(start.Text!="Repair connection" || !log.Text.Contains("failed")) throw new InvalidOperationException("Lost repair context.");
            if(!expanded || ClientSize.Height<=compact) throw new InvalidOperationException("History did not expand.");
            ShowDetails(false);
            if(ClientSize.Height!=compact) throw new InvalidOperationException("History did not collapse.");
            string version=Path.Combine(RuntimeDir,"app-1.0.1");
            string loader=Path.Combine(version,"resources","app.asar");
            Directory.CreateDirectory(loader);
            File.WriteAllText(Path.Combine(loader,"package.json"),"{\"main\":\"index.js\"}");
            File.WriteAllText(Path.Combine(loader,"index.js"),"");
            if(!HasDiscordResources(version)) throw new InvalidOperationException("Missing unpacked Discord loader.");
        }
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
    void ApplyTheme() {
        if(SystemInformation.HighContrast) {
            BackColor=SystemColors.Window;
            foreach(Control c in Controls) {
                c.ForeColor=SystemColors.WindowText;
                if(c is TextBox || c is Button || c is ComboBox) c.BackColor=SystemColors.Window;
            }
            return;
        }
        try {
            object light=Microsoft.Win32.Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1);
            if(!Object.Equals(light,0)) return;
        } catch(System.Security.SecurityException) { return; }
        dark=true;
        BackColor=Color.FromArgb(24,25,38);
        foreach(Control c in Controls) {
            if(c is Label) c.ForeColor=Color.FromArgb(232,234,249);
            if(c is TextBox || c is Button || c is ComboBox) {
                c.BackColor=Color.FromArgb(44,46,65);
                c.ForeColor=Color.White;
            }
            if(c is Button) ((Button)c).FlatStyle=FlatStyle.Flat;
            if(c is ComboBox) ((ComboBox)c).FlatStyle=FlatStyle.Flat;
        }
        start.BackColor=Color.FromArgb(79,88,207);
    }
    void DisplayMode() {
        foreach(var c in advancedViews) c.Visible=Advanced;
        summary.Visible=advice.Visible=!Advanced;
        status.Top=Advanced ? locate.Bottom+4 : task.Top-4;
        status.Font=Advanced ? history.Font : headline;
        status.AutoEllipsis=true;
    }
    void ShowDetails(bool visible) {
        expanded=visible;
        history.Visible=log.Visible=visible;
        openLog.Visible=visible && logFile!=null;
        openLog.Enabled=logFile!=null;
        git.Visible=visible && (Advanced || plan!="git");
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
        status.Font=Advanced ? history.Font : headline;
        status.Text=(warning?"⚠  ":success?"✓  ":"")+title;
        status.ForeColor=SystemInformation.HighContrast?SystemColors.WindowText:
            warning?(dark?Color.FromArgb(255,199,107):Color.FromArgb(141,74,0)):
            success?(dark?Color.FromArgb(129,238,214):Color.FromArgb(14,110,78)):history.ForeColor;
    }
    void ReviewTask() {
        Changed();
        if(!Advanced || busy) return;
        progress.Visible=false;
        State(Connect && discord.Text.Length==0 ? "Choose a Discord installation." :
            Mode=="build" ? "Only the selected source will be rebuilt." :
            Connect ? "Review the source and Discord location before continuing." :
            "Review the selected source before continuing.");
    }
    void Changed() {
        hint.Text=Hints[task.SelectedIndex];
        if(Advanced) start.Text=task.Text+"…";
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
        rescan.Visible=Advanced || start.Text!="Rescan";
        git.Visible=expanded && (Advanced || plan!="git");
        discord.Enabled=locate.Enabled=Connect && !busy;
        discord.Visible=locate.Visible=Advanced && Connect;
        unusedDiscord.Visible=Advanced && !Connect;
        unusedDiscord.Text=Connect?"":"No Discord location needed for "+task.Text+".";
        openLog.Visible=expanded && logFile!=null;
        openLog.Enabled=logFile!=null;
    }
    void PickSource() { Pick(source,"Choose a trusted source folder containing package.json."); }
    void PickDiscord() { Pick(discord,"Choose the Discord folder containing app-<version> folders."); }
    void Recover() {
        if(recovery!="source" && recovery!="discord") { Scan();return; }
        task.SelectedIndex=0;
        viewMode.SelectedIndex=1;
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
        return discord.Text.Length!=0 && RunningFolders().Contains(discord.Text.TrimEnd(Path.DirectorySeparatorChar),StringComparer.OrdinalIgnoreCase);
    }
    async void Check(bool detect) {
        if(busy) return;
        plan="blocked"; recovery=""; progress.Visible=false; Changed();
        summary.Text="";
        if(discord.Text.Length==0) {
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
        recovery="";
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
        var sourceName=!known ? "Not selected" :
            SourcePath.Length==0?"New managed copy":Path.GetFileName(SourcePath);
        summary.Text="Installed  "+version+"      ·      Available  1.2.0\r\nDiscord    "+discord.Text+"\r\nSource     "+sourceName;
        bool blocked=plan=="blocked" || plan=="git";
        bool running=!blocked && plan!="ready" && Running();
        State(running?"Discord is running":plan=="ready"?"Connected":plan=="git"?"Git required":
            plan=="blocked"?"Action needed":plan=="update"?"Update available":
            plan=="link"?"Connection required":plan=="rebuild"?"Rebuild required":"Ready to install",
            blocked || running,plan=="ready");
        advice.Text=running?"Quit Discord from the system tray, then continue with setup.":fields[5];
        log.Text="Setup check · "+mod.Text+" · "+plan+"\r\nPlugin build  "+fields[4]+
            "\r\nDiscord  "+discord.Text+"\r\nSource  "+(known && SourcePath.Length>0?SourcePath:sourceName);
        if(logFile!=null) log.AppendText("\r\nPrevious setup output is available in Open full log.");
    }
    void LaunchDiscord() {
        string channel=Path.GetFileName(discord.Text);
        string updater=Path.Combine(discord.Text,"Update.exe");
        if(!new []{"Discord","DiscordCanary","DiscordPTB","DiscordDevelopment"}.Contains(channel) ||
            !String.Equals(discord.Text,Path.Combine(Local,channel),StringComparison.OrdinalIgnoreCase) || !File.Exists(updater)) {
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
        if(batch.Length==0) return;
        foreach(string line in batch) {
            if(busy && !probing && new []{"Checking ","Installing ","Building ","Applying ","Verifying ","Downloading ","Fetching "}.Any(x=>line.StartsWith(x))) {
                int stage=line.StartsWith("Building ")?60:line.StartsWith("Applying ")||line.StartsWith("Verifying ")?80:40;
                progress.Value=Math.Max(progress.Value,stage);
                status.Text="Step "+(progress.Value/20)+" of 5   ·   "+line;
            }
        }
        string text=String.Join(Environment.NewLine,batch)+Environment.NewLine;
        if(log.TextLength>56000) log.Text=log.Text.Substring(log.TextLength-32000);
        log.AppendText(text);
        if(!probing) try { File.AppendAllText(logFile,text); } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    async void Run(object sender, EventArgs e) {
        if(busy) return;
        if(!Advanced) {
            if(plan=="ready") { LaunchDiscord();return; }
            if(plan=="git") { Open("https://git-scm.com/install/windows");return; }
            if(plan=="blocked") { Recover();return; }
        }
        if(Connect && discord.Text.Length==0) { status.Text="Choose a Discord folder or rescan.";return; }
        if(Advanced && Mode!="install" && Mode!="build" && SourcePath=="") { status.Text="Choose an existing source folder.";return; }
        if((Connect || Mode=="client" || Mode=="restore") && Running()) {
            if(Advanced) State("Quit Discord from the system tray, then retry.",true);
            else { State("Discord is running",true); advice.Text="Quit Discord from the system tray, then retry."; }
            return;
        }
        string[] review=null;
        if(Advanced && Mode=="client") {
            await Execute(true,false,true);
            var line=log.Lines.LastOrDefault(x=>x.StartsWith("SWCLIENT|"));
            if(line==null || (review=line.Split('|')).Length!=4) {
                State("Could not review the update. See Details.",true); ShowDetails(true);return;
            }
            if(Running()) {status.Text="Quit Discord before updating.";return;}
        }
        string path=SourcePath=="" ? Path.Combine(Home,"clients",mod.Text) : SourcePath;
        string detail=(Advanced?hint.Text:advice.Text)+"\n\n"+path+(Connect?"\n\nDiscord may be modified at\n"+discord.Text:"")+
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
        busy=true; foreach(var c in inputs)c.Enabled=false;
        progress.Visible=!check; progress.Value=check?0:20; log.Clear();
        State(check?"Checking setup…":"Step 1 of 5   ·   Checking tools…");
        if(!check) status.Font=history.Font;
        if(!check && !Advanced) advice.Text="Keep setup open while the selected operation finishes.";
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
                if(Connect && Running()) {
                    status.Text="Exit Discord completely from the system tray, then retry."; return;
                }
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
            info.EnvironmentVariables["SW_DISCORD"]=discord.Text;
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
            busy=false;foreach(var c in inputs)c.Enabled=true;
            progress.Visible=false; probing=false; Changed();
        }
    }
    void Finished(int code) {
        if(SourcePath=="") Sources();
        recovery="";
        if(code==20) {
            task.SelectedIndex=0; plan="rebuild";
            advice.Text="Rebuild the desktop client before reconnecting.";
        } else if(code==21) {
            task.SelectedIndex=1; plan="link";
            advice.Text="Check the log, quit Discord and repair without rebuilding.";
        } else if(!Advanced && code==0) {
            plan="ready"; summary.Text="Installed  1.2.0      ·      Available  1.2.0\r\nDiscord    "+discord.Text+"\r\nSource     "+Path.GetFileName(SourcePath);
            advice.Text="Open Discord and enable StreamWindows in Plugins.";
        } else if(!Advanced) {
            plan="blocked"; advice.Text=log.Lines.LastOrDefault(x=>x.StartsWith("Next step: ")) ?? "Review Details, correct the issue and rescan.";
        }
        State(code==0 ? (Advanced?"Finished · "+task.Text:"Connected") :
            code==20 ? "Rebuild required" : code==21 ? "Build verified · Repair required" : "Setup stopped · Review Details",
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
            return 1;
        } finally { Cleanup(); }
    }
}
