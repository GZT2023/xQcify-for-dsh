using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
class Follow {
    const string stopName=@"Local\xQcifyCloseOverlay";
    static bool Open(){
        foreach(string name in new[]{"ChatGPT","Codex"}){
            foreach(var p in Process.GetProcessesByName(name)){
                using(p)try{
                    if(p.MainWindowHandle!=IntPtr.Zero &&
                       p.MainModule.FileName.IndexOf(@"\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)>=0)return true;
                }catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}
            }
        }
        return false;
    }
    class State {
        int absent;
        bool started;
        public int Step(bool open){
            if(open){
                absent=0;
                if(started)return 0;
                started=true;
                return 1;
            }
            if(started && ++absent>=2){started=false;return -1;}
            return 0;
        }
    }
    static int Main(string[] args){
        var state=new State();
        if(args.Length>0 && args[0]=="test"){
            int[] expected={0,1,0,0,0,0,-1,0,1};
            int i=0;
            foreach(bool open in new[]{false,true,true,false,true,false,false,false,true})
                if(state.Step(open)!=expected[i++])return 1;
            return Open()?0:2;
        }
        string dir=AppDomain.CurrentDomain.BaseDirectory;
        string link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"xQcify Follow.lnk");
        bool first;
        using(var mutex=new Mutex(true,@"Local\xQcifyFollow",out first)){
            if(!first)return 0;
            using(var stop=new EventWaitHandle(false,EventResetMode.ManualReset,stopName)){
                while(File.Exists(link)){
                    int action=state.Step(Open());
                    if(action<0)stop.Set();
                    if(action>0){
                        stop.Reset();
                        try{
                            using(Process.Start(new ProcessStartInfo(Path.Combine(dir,"xQcify.exe")){WorkingDirectory=dir,UseShellExecute=false})){}
                        }catch(System.ComponentModel.Win32Exception){state=new State();}
                    }
                    Thread.Sleep(2000);
                }
                stop.Reset();
            }
        }
        return 0;
    }
}
