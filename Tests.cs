using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Linq;
class Tests {
    static void Assert(bool b,string note){if(!b){Console.WriteLine(note);Environment.Exit(1);}}
    static bool Kept(string raw,string output){
        int pos=0;
        foreach(char c in output)if(pos<raw.Length && raw[pos]==c)pos++;
        return pos==raw.Length;
    }
    static void Main(){
        Console.OutputEncoding=Encoding.UTF8;
        string sample="帮我优化一下首页的加载速度，顺便调整按钮的动画，不要改动现有接口。";
        string spoken="语音输入的提示词读起来有点生硬，请改写得更自然。";
        string[] tests={sample,spoken,"保留原文（包括标点，不能丢），调用 fn(a, b)，不要提交。","检查 C:\\src\\App.cs，保留“优化一下，别改掉这句话”，不要提交 Git。",
        "如果测试失败，就停止部署。只读检查，禁止写入。",
        "检查 `fn(a, b, c)` 和 https://example.com/a,b?x=12.6，最多处理 3,000 条。",
        "Please fix the animation, keep the interface intact. Do not commit.","优化性能","改写提示词"};
        string[] protectedParts={"不要改动现有接口","C:\\src\\App.cs","“优化一下，别改掉这句话”","不要提交 Git","如果测试失败，就停止部署。","`fn(a, b, c)`","https://example.com/a,b?x=12.6","3,000","Do not commit."};
        foreach(string raw in tests){
            var set=new HashSet<string>();
            for(int i=0;i<100;i++){
                string r=FullRewrite.Run(raw);
                Assert(Kept(raw,r),"input lost");
                foreach(char mark in "（）()")Assert(raw.Count(c=>c==mark)==r.Count(c=>c==mark),"added parentheses");
                Assert(!r.Any(char.IsControl),"control chars");
                foreach(string part in protectedParts)if(raw.Contains(part))Assert(r.Contains(part),part);
                Assert(r.Length>raw.Length+70,"too short "+r);
                set.Add(r);
                if((i==0 && raw==sample) || (i<3 && raw==spoken))Console.WriteLine(r);
            }
            Assert(set.Count>=10,"variation");
            Console.WriteLine("length "+raw.Length+" -> "+set.Average(x=>x.Length).ToString("F0")+" distinct "+set.Count);
        }
        for(int i=0;i<80;i++){
            var net=FullRewrite.Run("排查 WebSocket 在 60 秒后断开，只分析，不改代码。");
            Assert(net.Split(new[]{"60 秒"},StringSplitOptions.None).Length>=3,"duration missing");
            var mixed=FullRewrite.Run(sample);
            Assert(mixed.Contains("厨师")||mixed.Contains("钥匙"),"guard lost");
            var speech=FullRewrite.Run(spoken);
            Assert(!speech.Contains("耳朵") && !speech.Contains("音效"),"voice input mistaken for audio");
            var specific=FullRewrite.Run("把柚子汽水换成冰镇乌龙茶");
            Assert(specific.Contains("「冰镇乌龙茶」"),"missing new value");
        }
        Console.WriteLine(FullRewrite.Run("把柚子汽水换成冰镇乌龙茶"));
        Console.WriteLine(FullRewrite.Run("打开仓库后装备栏消失了，先别改代码。"));
        string large=string.Concat(Enumerable.Repeat(sample,240)).Substring(0,6000);
        var sw=Stopwatch.StartNew();
        for(int i=0;i<100;i++)Assert(Kept(large,FullRewrite.Run(large)),"long");
        Console.WriteLine("6000 avg ms "+sw.Elapsed.TotalMilliseconds/100);
    }
}
