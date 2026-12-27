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

[assembly: System.Reflection.AssemblyVersion("1.1.5.0")]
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
        "Rebuild from a verified 0.3.0 backup. Requires an existing 1.1.5 installation.",
        "Check the latest client code and build separately. The current managed build is saved.",
        "Restore the full build saved before the last client update. Keep the replaced files."
    };
    readonly ComboBox mod, task, source, discord;
    readonly Label status, hint;
    readonly TextBox log;
    readonly Button start;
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
        var b=Add(new Button {Text=name,UseVisualStyleBackColor=true},x,y,w,34);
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
        TextLine("Installer and plugin   /   v1.1.5",98,56,393,25);
        Add(new Panel{BackColor=Color.FromArgb(78,76,204)},30,94,644,3);
        mod=SelectBox("Client",117,240); mod.Items.AddRange(new object[]{"Vencord","Equicord"}); mod.SelectedIndex=0;
        Btn("Rescan",565,113,109,delegate { Scan(); });
        int before=Controls.Count;
        task=SelectBox("Action",162,240); task.Items.AddRange(Tasks); task.SelectedIndex=0;
        hint=TextLine("",130,194,545,43);
        source=SelectBox("Source",248,427);
        Btn("Choose...",565,244,109,delegate { Pick(source,"Choose a trusted source folder containing package.json."); });
        discord=SelectBox("Discord",293,427);
        Btn("Locate...",565,289,109,delegate { Pick(discord,"Choose the Discord folder containing app-<version> folders."); });
        advancedViews=Controls.Cast<Control>().Skip(before).ToArray();
        summary=TextLine("",30,160,644,89,true);
        advice=TextLine("",30,250,644,73);
        Btn("Check for updates",30,337,185,CheckUpdates,false);
        Btn("Get Git",248,337,112,delegate { Open("https://git-scm.com/install/windows"); },false);
        Btn("Show log",562,337,112,delegate {
            if(logFile!=null) Open(logFile); else MessageBox.Show("The first log is created when setup starts.");
        },false);
        status=TextLine("",28,380,646,44,true);
        progress=Add(new ProgressBar{Minimum=0,Maximum=100},30,428,644,7);
        log=Add(new TextBox{Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,BackColor=Color.FromArgb(245,247,251),
            ForeColor=Color.FromArgb(34,49,72),Font=new Font("Consolas",9),AccessibleName="Setup log",
            Text="Setup logs stay on this PC. If Git is missing, use Get Git and reopen the installer after setup."},30,450,644,132);
        TextLine("Exit Discord from the system tray before applying.",28,597,413,42);
        start=Btn("Continue",453,600,221,Run);
        start.FlatStyle=FlatStyle.Flat; start.FlatAppearance.BorderSize=0;
        start.UseVisualStyleBackColor=false; start.BackColor=Color.FromArgb(67,59,185); start.ForeColor=Color.White;
        AcceptButton=start;
        viewMode.SelectedIndexChanged+=delegate {
            DisplayMode();
            if(!Advanced) { Sources(); if(!smoke) Check(false); }
            else { Changed(); status.Text="Review your client, source and Discord selection."; }
        };
        mod.SelectedIndexChanged+=delegate {
            if(selecting) return;
            Sources(); if(!Advanced) Check(false);
        };
        task.SelectedIndexChanged+=delegate { Changed(); };
        FormClosing+=delegate(object sender,FormClosingEventArgs e) { if(busy) {e.Cancel=true; status.Text="Wait for the current operation to finish."; } };
        Sources(); DisplayMode(); Changed(); ApplyTheme();
        if (!smoke) Shown+=delegate { Scan(); };
        else {
            viewMode.SelectedIndex=1;
            if(!ReleaseMessage("v1.10.0").Contains("available") || !ReleaseMessage("v1.1.5").Contains("No newer"))
                throw new InvalidOperationException("Version comparison failed.");
            if(!Advanced || advancedViews.Length<8) throw new InvalidOperationException("Advanced controls missing.");
            task.SelectedIndex=2;
            viewMode.SelectedIndex=0;
            if(!Connect) throw new InvalidOperationException("Standard mode lost the Discord check.");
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
        return latest>new Version("1.1.5") ? "StreamWindows "+tag+" is available." :
            "No newer stable release found. This installer includes v1.1.5.";
    }
    async void CheckUpdates(object sender,EventArgs e) {
        var button=(Button)sender;
        button.Enabled=false; button.Text="Checking GitHub...";
        string result;
        try {
            using(var http=new System.Net.Http.HttpClient()) {
                http.Timeout=TimeSpan.FromSeconds(8);
                http.DefaultRequestHeaders.UserAgent.ParseAdd("StreamWindows/1.1.5");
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
        start.BackColor=Color.FromArgb(92,74,214);
        status.ForeColor=Color.FromArgb(129,238,214);
    }
    void DisplayMode() {
        foreach(var c in advancedViews) c.Visible=Advanced;
        summary.Visible=advice.Visible=!Advanced;
    }
    void Changed() {
        hint.Text=Hints[task.SelectedIndex];
        if(Advanced) start.Text=task.Text+"...";
        else switch(plan) {
            case "install": start.Text="Install StreamWindows"; break;
            case "update": start.Text="Update to 1.1.5"; break;
            case "link": start.Text="Repair connection"; break;
            case "rebuild": start.Text="Rebuild and repair"; break;
            case "prepare": start.Text="Prepare and install"; break;
            case "ready": start.Text="Open Discord"; break;
            case "git": start.Text="Get Git"; break;
            default: start.Text="Rescan"; break;
        }
        discord.Enabled=Connect && !busy;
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
        plan="blocked"; progress.Value=0; Changed();
        summary.Text=discord.Text.Length==0?"Discord not found":discord.Text;
        if(discord.Text.Length==0) {
            advice.Text="Launch Discord once and click Rescan. For a custom location, choose Advanced and click Locate.";
            status.Text="Choose a Discord installation to continue."; return;
        }
        advice.Text="Checking local tools and client files. No downloads or changes to Discord.";
        await Execute(true,detect);
    }
    void ShowPlan() {
        var line=log.Lines.LastOrDefault(x=>x.StartsWith("SWPLAN|"));
        var fields=(line??"").Split('|');
        if(fields.Length!=6 || !mod.Items.Contains(fields[2])) {
            status.Text="Setup check failed. Review the log and rescan.";
            advice.Text="Check that Git and Discord are installed."; plan="blocked"; return;
        }
        selecting=true;
        try { mod.SelectedItem=fields[2]; Sources(); }
        finally { selecting=false; }
        if(fields[3].Length>0) foreach(string path in source.Items) {
            if(Path.GetFileName(path)==fields[3]) {source.SelectedItem=path;break;}
        }
        plan=fields[1];
        summary.Text="Discord     "+discord.Text+"\r\nPlugin        "+fields[4]+"   /   1.1.5 included\r\nSource      "+
            (plan=="blocked"?"Review in Advanced":SourcePath.Length==0?"New managed copy":Path.GetFileName(SourcePath));
        advice.Text=fields[5];
        status.Text=plan=="ready"?"Connected. This build matches the bundled plugin.":
            (plan=="blocked"||plan=="git"?"Action needed before setup.":
            Running()?"Quit Discord from the system tray before continuing.":"Review the recommendation and continue.");
        progress.Value=plan=="ready"?100:0;
        log.Text="Setup checks\r\n"+fields[5]+"\r\n\r\nUse Advanced for manual paths, build only, removal or rollback. Your build log will appear here.";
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
        status.Text=discord.Items.Count>0 ? "Ready. Review the selected client and Discord installation." :
            "No Discord installation found. Locate the Discord folder or choose Build only.";
    }
    void Pick(ComboBox box,string message) {
        using(var panel=new FolderBrowserDialog { Description=message,ShowNewFolderButton=false,SelectedPath=box==discord?Local:Home }) {
            if(panel.ShowDialog()!=DialogResult.OK) return;
            string path=panel.SelectedPath;
            if(box==discord && Path.GetFileName(path).StartsWith("app-")) path=Path.GetDirectoryName(path);
            if(!box.Items.Contains(path)) box.Items.Add(path);
            box.SelectedItem=path; status.Text="Selected "+path;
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
                status.Text="Step "+(progress.Value/20)+" of 5   /   "+line;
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
            if(plan=="blocked") { Scan();return; }
        }
        if(Connect && discord.Text.Length==0) { status.Text="Choose a Discord folder or rescan.";return; }
        if(Advanced && Mode!="install" && Mode!="build" && SourcePath=="") { status.Text="Choose an existing source folder.";return; }
        if((Connect || Mode=="client" || Mode=="restore") && Running()) {
            status.Text="Exit Discord completely from its system tray icon, then retry."; return;
        }
        string[] review=null;
        if(Advanced && Mode=="client") {
            await Execute(true,false,true);
            var line=log.Lines.LastOrDefault(x=>x.StartsWith("SWCLIENT|"));
            if(line==null || (review=line.Split('|')).Length!=4) {
                status.Text="Could not review the update. See the log for details.";return;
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
        progress.Value=check?0:20; log.Clear(); status.Text=check?"Checking setup...":"Step 1 of 5   /   Checking tools...";
        int code=-1;
        try {
            if(!check) {
                string dir=Path.Combine(Home,"logs"); Directory.CreateDirectory(dir);
                logFile=Path.Combine(dir,"setup-"+Guid.NewGuid().ToString()+".log");
                File.WriteAllText(logFile,"");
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
            if(SourcePath=="") Sources();
            if(code==20) {
                task.SelectedIndex=0; plan="rebuild";
                advice.Text="The desktop build is missing or does not match. Rebuild it before reconnecting.";
            } else if(code==21) {
                task.SelectedIndex=1; plan="link";
                advice.Text="Build verified. Check the log, quit Discord and repair without rebuilding.";
            } else if(!Advanced && code==0) {
                plan="ready"; summary.Text=mod.Text+"   /   StreamWindows 1.1.5 installed\r\n"+discord.Text;
                advice.Text="Open Discord and enable StreamWindows in the client's Plugins settings.";
            } else if(!Advanced) {
                plan="blocked"; advice.Text=log.Lines.LastOrDefault(x=>x.StartsWith("Next step: ")) ?? "Review the log below, correct the issue and rescan.";
            }
            status.Text=code==0 ? "Step 5 of 5   /   "+(log.Lines.LastOrDefault(x=>x.Trim().Length>0) ?? "Finished.") :
                code==20 ? "Rebuild required. Choose Install or update to rebuild and reconnect." :
                code==21 ? "Build verified. Review the log and retry Repair connection." :
                log.Lines.LastOrDefault(x=>x.StartsWith("Setup stopped. "))??"Setup stopped. Check the log below, then retry.";
        } catch(Exception ex) { status.Text="Could not start setup.";log.AppendText(ex.Message); }
        finally {
            busy=false;foreach(var c in inputs)c.Enabled=true;
            if(!check && code==0) progress.Value=100; probing=false; Changed();
        }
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
