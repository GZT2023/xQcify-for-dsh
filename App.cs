using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Windows.Automation;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using AE = System.Windows.Automation.AutomationElement;

class Overlay : Form {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr h,int id,uint mods,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] data,int size);
    [StructLayout(LayoutKind.Explicit,Size=40)] struct Input {
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public ushort key;
        [FieldOffset(10)] public ushort scan;
        [FieldOffset(12)] public uint flags;
    }
    // A single keyboard batch. No clipboard, Enter key or simulated mouse clicks.
    static bool Insert(string text) {
        var keys=new List<Input>();
        Action<ushort,uint> vk=(k,f)=>keys.Add(new Input{type=1,key=k,flags=f});
        vk(17,0); vk(65,0); vk(65,2); vk(17,2);
        foreach(char c in text) {
            keys.Add(new Input{type=1,scan=c,flags=4});
            keys.Add(new Input{type=1,scan=c,flags=6});
        }
        return SendInput((uint)keys.Count,keys.ToArray(),40)==keys.Count;
    }
    static string Read(AE a) {
        return ((ValuePattern)a.GetCurrentPattern(ValuePattern.Pattern)).Current.Value;
    }
    static bool Codex(IntPtr h) {
        int pid; GetWindowThreadProcessId(h,out pid);
        using(var p=Process.GetProcessById(pid)) {
            if(!p.ProcessName.Equals("ChatGPT",StringComparison.OrdinalIgnoreCase) &&
               !p.ProcessName.Equals("Codex",StringComparison.OrdinalIgnoreCase)) return false;
            return p.MainModule.FileName.IndexOf(@"\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)>=0;
        }
    }
    static bool IsComposer(AE a){
        if(a==null)return false;
        var c=a.Current;
        return c.ControlType==ControlType.Edit && !c.IsOffscreen && !c.BoundingRectangle.IsEmpty
            && (" "+c.ClassName+" ").Contains(" ProseMirror ");
    }
    static bool Same(AE a,AE b){
        return a!=null && b!=null && Automation.Compare(a,b);
    }
    static AE Find(IntPtr h){
        var edits=AE.FromHandle(h).FindAll(TreeScope.Descendants,new PropertyCondition(AE.ControlTypeProperty,ControlType.Edit));
        AE result=null;
        int count=0;
        foreach(AE a in edits){
            if(!IsComposer(a))continue;
            if(a.Current.HasKeyboardFocus)return a;
            result=a;count++;
        }
        return count==1?result:null;
    }
    static bool EditorFocused(AE a){
        return IsComposer(a) && (a.Current.HasKeyboardFocus || Same(a,AE.FocusedElement));
    }
    // The browser exposes focus asynchronously after SetFocus. Never move it back
    // after a user switches apps, changes the draft or selects another editor.
    static async System.Threading.Tasks.Task<bool> Ready(AE a,IntPtr window,string raw,bool click){
        for(int n=0;n<14;n++){
            if(window!=GetForegroundWindow() || !IsComposer(a) || Read(a)!=raw)return false;
            if(EditorFocused(a))return true;
            if(!click)return false;
            if(n==0){
                var current=AE.FocusedElement;
                if(IsComposer(current) && !Same(a,current))return false;
                a.SetFocus();
            }
            await System.Threading.Tasks.Task.Delay(35);
        }
        return false;
    }
    readonly System.Threading.EventWaitHandle closeSignal=new System.Threading.EventWaitHandle(false,System.Threading.EventResetMode.ManualReset,@"Local\xQcifyCloseOverlay");
    readonly Timer timer=new Timer{Interval=350};
    readonly NotifyIcon tray=new NotifyIcon{Icon=SystemIcons.Application,Text="xQcify"};
    readonly ContextMenuStrip menu=new ContextMenuStrip();
    readonly string config=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"xQcify","tier.txt");

    bool pending,busy,press;
    int activeKey;
    DateTime nextKeyTry;
    readonly ToolTip tip=new ToolTip();
    IntPtr target;
    AE edit;
    DateTime until;
    protected override bool ShowWithoutActivation { get{return true;} }
    protected override CreateParams CreateParams {
        get {var cp=base.CreateParams;cp.ExStyle|=0x08000080;return cp;}
    }
    protected override void WndProc(ref Message m) {
        if(m.Msg==0x21){m.Result=(IntPtr)3;return;}
        // Consume button messages before WinForms can move keyboard focus.
        if(m.Msg==0x201){press=true;Capture=true;return;}
        if(m.Msg==0x202){
            bool run=press && ClientRectangle.Contains(CursorPosition(m.LParam));
            press=false;Capture=false;
            if(run && !busy && target==GetForegroundWindow())Rewrite(true);
            return;
        }
        if(m.Msg==0x215)press=false;
        if(m.Msg==0x312){if(!busy && activeKey!=0 && m.WParam.ToInt32()==1){pending=true;until=DateTime.UtcNow.AddSeconds(2);timer.Interval=35;}return;}
        base.WndProc(ref m);
    }
    string hint;
    DateTime hintEnd;
    static Point CursorPosition(IntPtr lp){
        int v=unchecked((int)lp.ToInt64());
        return new Point((short)v,(short)(v>>16));
    }
    void SetShortcutInfo(string label){
        tray.Text="xQcify · "+label;
        tip.SetToolTip(this,"点击改写，再点换一版  ·  "+label);
    }
    void BindShortcut(){
        if(activeKey!=0 || DateTime.UtcNow<nextKeyTry)return;
        foreach(int key in new[]{88,120}){
            if(RegisterHotKey(Handle,1,0x4006,(uint)key)){
                activeKey=key;
                SetShortcutInfo(key==88?"Ctrl+Shift+X":"Ctrl+Shift+F9");
                return;
            }
        }
        nextKeyTry=DateTime.UtcNow.AddSeconds(10);
        SetShortcutInfo("点击按钮改写");
    }
    Overlay() {
        FormBorderStyle=FormBorderStyle.None; ShowInTaskbar=false; TopMost=true;
        StartPosition=FormStartPosition.Manual; Text="xQcify";
        BackColor=Color.FromArgb(34,35,43); DoubleBuffered=true; Cursor=Cursors.Hand;
        menu.Items.Add("退出 xQcify",null,delegate{Application.Exit();});
        tray.ContextMenuStrip=menu; tray.Visible=Environment.GetCommandLineArgs().Length==1;
        SetShortcutInfo("输入框内可用");
        Application.ApplicationExit+=delegate{timer.Stop();ReleaseKeys();tip.Dispose();tray.Dispose();};
        timer.Tick+=delegate{Tick();}; timer.Start();
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics; g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        if(hint!=null || busy){
            TextRenderer.DrawText(g,busy?"改写中…":hint,Font,ClientRectangle,Color.Gold,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
            return;
        }
        float u=Height/30f;
        g.ScaleTransform(u,u);
        g.FillPolygon(Brushes.Gold,new Point[]{new Point(21,5),new Point(12,17),new Point(18,17),new Point(16,25),new Point(26,12),new Point(20,12)});
        using(var f=new Font("Segoe UI",13,FontStyle.Bold,GraphicsUnit.Pixel))
            g.DrawString("xQcify",f,Brushes.White,28,6);
    }
    bool probing;
#if CLICKTEST
    int verified;
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr w,IntPtr l);
#endif
    int misses;
    string lastStatus;
    void Status(string state){
        if(probing || state==lastStatus)return;
        lastStatus=state;
        try{
            Directory.CreateDirectory(Path.GetDirectoryName(config));
            File.WriteAllText(Path.ChangeExtension(config,"status"),DateTime.Now.ToString("s")+" "+state);
        }catch(Exception){}
    }
    void Retry(string reason){
        edit=null;ReleaseKeys();
        Status(reason);
        if(++misses>=3)Hide();
    }
    void Tick(){
        if(!probing && closeSignal.WaitOne(0)){Application.Exit();return;}
        if(menu.Visible || busy || press)return;
        if(hint!=null && DateTime.UtcNow>=hintEnd){hint=null;Invalidate();}
        try {
            var h=probing?target:GetForegroundWindow();
            if(pending){
                if(DateTime.UtcNow<until && (GetAsyncKeyState(17)<0 || GetAsyncKeyState(16)<0 || (activeKey!=0 && GetAsyncKeyState(activeKey)<0)))return;
                pending=false;timer.Interval=350;
                if(DateTime.UtcNow<until && h==target && activeKey!=0)Rewrite(false);
                return;
            }
            if(!Codex(h)){Status("background");ResetTarget();return;}
            if(target!=h){ResetTarget();target=h;}
            if(edit==null || (!Visible && !probing) || edit.Current.IsOffscreen)edit=Find(h);
            if(edit==null){Retry("editor unavailable");return;}
            var r=edit.Current.BoundingRectangle;
            if(r.IsEmpty || (!probing && h!=GetForegroundWindow())){ResetTarget();return;}
            if(!probing && EditorFocused(edit))BindShortcut();
            else ReleaseKeys();
            // Use the open interval between existing toolbar buttons.
            var parent=TreeWalker.ControlViewWalker.GetParent(edit);
            var buttons=parent.FindAll(TreeScope.Children,new PropertyCondition(AE.ControlTypeProperty,ControlType.Button));
            double left=r.Left,right=r.Right,height=0,y=0;
            foreach(AE b in buttons){
                var box=b.Current.BoundingRectangle;
                if(box.IsEmpty || box.Top<r.Bottom-3 || box.Top>r.Bottom+40)continue;
                height=box.Height;y=box.Top;
                if(box.Left<r.Left+r.Width*.5)left=Math.Max(left,box.Right);
                else right=Math.Min(right,box.Left);
            }
            int size=(int)(height*.88);
            if(size<15 || right-left<size*3+18){Retry("toolbar "+buttons.Count+" size "+size+" gap "+(right-left));return;}
            misses=0;
            var bounds=new Rectangle((int)((left+right-size*3)/2),(int)(y+(height-size)/2),size*3,size);
            if(Bounds!=bounds){
                Bounds=bounds;
                using(var path=new System.Drawing.Drawing2D.GraphicsPath()){
                    path.AddArc(0,0,size,size,90,180);path.AddArc(size*2,0,size,size,270,180);path.CloseFigure();
                    Region=new Region(path);
                }
            }
            if(!probing && GetForegroundWindow()==h){
                if(!Visible)Show();
                Status(Visible?"visible "+bounds:"show failed");
            }
        }catch(Exception ex){Retry(ex.GetType().Name);}
    }
    void ReleaseKeys(){
        if(activeKey!=0){
            UnregisterHotKey(Handle,1);
            activeKey=0;
        }
        pending=false;timer.Interval=350;
    }
    void ResetTarget(){ReleaseKeys();Hide();edit=null;target=IntPtr.Zero;}
    string previous,original;
    void Flash(string text){
        hint=text;hintEnd=DateTime.UtcNow.AddSeconds(3);Invalidate();
    }
    async void Rewrite(bool click){
        if(busy || edit==null || target!=GetForegroundWindow())return;
        busy=true;hint=null;Invalidate();
        try {
            var window=target;
            var a=Find(window);
            if(a==null || window!=GetForegroundWindow() || !Same(edit,a)){
                edit=a;Flash("请点入输入框");return;
            }
            if(!click && !EditorFocused(a))return;
            string raw=Read(a);
#if CLICKTEST
            if(!EditorFocused(a))return;
            raw=Read(a);
            if(await Ready(a,window,raw,false) && EditorFocused(a) && window==GetForegroundWindow())verified++;
            return;
#else
            bool repeat=raw.Trim()==previous;
            string body=repeat?original:raw.Trim();
            if(body.Length==0){Flash("先输入需求");return;}
            if(body.Length>6000 || raw.Contains("```") || raw.Contains("\uFFFC")){
                Flash("请用纯文本");return;
            }
            string output=FullRewrite.Run(body);
            if(GetForegroundWindow()!=window || target!=window || !Same(edit,a) || Read(a)!=raw){
                Flash("草稿未替换");return;
            }
            if(!await Ready(a,window,raw,click)){
                if(window==GetForegroundWindow())Flash("请点入输入框");
                return;
            }
            foreach(int k in new[]{16,17,18,91,92})if(GetAsyncKeyState(k)<0){Flash("请松开按键");return;}
            if(!EditorFocused(a) || Read(a)!=raw || window!=GetForegroundWindow())return;
            if(!Insert(output)){Flash("检查草稿");return;}
            original=body; previous=output;
            await System.Threading.Tasks.Task.Delay(180);
            if(Read(a).Trim()!=output)Flash("检查草稿");
#endif
        }
        catch(Exception ex){Flash("改写失败");tray.Text="xQcify · "+ex.GetType().Name;}
        finally{busy=false;Invalidate();}
    }
    [STAThread] static void Main(string[] args){
        SetProcessDpiAwarenessContext((IntPtr)(-4));
        Application.EnableVisualStyles();
        if(args.Length>0 && args[0]=="probe"){
            using(var writer=new StreamWriter("probe.txt")){
                foreach(var p in Process.GetProcessesByName("ChatGPT")){
                    var h=p.MainWindowHandle;if(h==IntPtr.Zero || !Codex(h))continue;
                    var a=Find(h);if(a==null)continue;
                    using(var sample=new Overlay()){
                        sample.probing=true;sample.target=h;sample.edit=a;sample.Tick();
                        writer.WriteLine("Placement "+sample.Bounds);
                        writer.WriteLine("Editor found, focused="+EditorFocused(a));
                        if(GetForegroundWindow()==h && EditorFocused(a)){
                            sample.BindShortcut();
                            writer.WriteLine("Shortcut "+sample.activeKey);
#if CLICKTEST
                            for(int k=0;k<5;k++){
                                var xy=(IntPtr)1048626;
                                SendMessage(sample.Handle,0x201,(IntPtr)1,xy);
                                SendMessage(sample.Handle,0x202,IntPtr.Zero,xy);
                            }
                            writer.WriteLine("Focused after button clicks: "+sample.verified+"/5");
#endif
                            sample.ReleaseKeys();
                            writer.WriteLine("Ready "+Ready(a,h,Read(a),false).GetAwaiter().GetResult());
                        }
                        sample.tip.Dispose();sample.tray.Dispose();sample.timer.Stop();
                    }
                    writer.WriteLine("Editor {0}, blank={1}",a.Current.BoundingRectangle,string.IsNullOrWhiteSpace(Read(a)));
                    var parent=TreeWalker.ControlViewWalker.GetParent(a);
                    writer.WriteLine("Buttons "+parent.FindAll(TreeScope.Children,new PropertyCondition(AE.ControlTypeProperty,ControlType.Button)).Count);
                }
            }
            return;
        }
        bool created;
        using(var mutex=new System.Threading.Mutex(true,"Local\\xQcifyCodex",out created)){
            if(!created)return;
            using(var app=new Overlay()){Application.Run();}
        }
    }
}
