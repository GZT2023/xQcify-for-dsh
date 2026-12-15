using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

// Connect intact spans with spoken transitions chosen from both sides of a pause.
static partial class FullRewrite {
    static readonly Random rng=new Random();
    static readonly Queue<int> recent=new Queue<int>();
    static readonly HashSet<string> lastPhrases=new HashSet<string>();
    static readonly HashSet<string> thisRound=new HashSet<string>();
    static string Pick(params string[] items){
        int start=rng.Next(items.Length);
        for(int pass=0;pass<2;pass++){
            for(int i=0;i<items.Length;i++){
                string phrase=items[(start+i)%items.Length];
                if((pass==0 && lastPhrases.Contains(phrase)) || !thisRound.Add(phrase))continue;
                return phrase;
            }
        }
        return items[start];
    }

    static readonly Regex protectedSpans=new Regex(@"`[^`]*`|“[^”]*”|「[^」]*」|『[^』]*』|《[^》]*》|""(?:\\.|[^""\\])*""|'[^'\n]*'|https?://[^\s，。！？；]+|(?:[a-zA-Z]:\\|\.{0,2}/|\\\\)[^\s，。！？；]+|\d+(?:[.,]\d+)+");
    // Work on a same-length mask so punctuation inside literals stays intact.
    static List<int> Cuts(string mask,bool cn){
        var cuts=new List<int>();
        int depth=0,last=0;
        for(int i=0;i<mask.Length-1;i++){
            char c=mask[i];
            if("（([{【".IndexOf(c)>=0)depth++;
            if("）)]}】".IndexOf(c)>=0 && depth>0)depth--;
            if(depth>0)continue;
            bool strong="。！？；!?;".IndexOf(c)>=0 || (c=='.' && char.IsWhiteSpace(mask[i+1]));
            if(!strong && "，,".IndexOf(c)<0)continue;
            if(i-last<(cn?5:15) || mask.Length-i<(cn?6:14))continue;
            if("，。！？；,;!?".IndexOf(mask[i+1])>=0)continue;
            string before=mask.Substring(last,i-last);
            if(!strong && Regex.IsMatch(before,@"(?:如果|假如|只有|除非|只要|一旦|当|因为|禁止|(?<!能)不能|不要|不得|不允许|例如|包括|\bif\b|\bunless\b|\bdo not\b)[^。！？；.!?;]*$",RegexOptions.IgnoreCase))continue;
            cuts.Add(i+1);last=i+1;
        }
        return cuts;
    }
    static readonly Regex boundary=new Regex(@"^(?:[\s，,。；.！!?？]*(?:另外|还有|但|然后|也|请|先|注意|暂时|目前|这次|千万|绝对|并且|并|一定|记得|and |please )?\s*){1,3}(?:不要|别(?!的)|不许|请勿|不得|不准|不能|不允许|无需|不用|不改|不动|不做|不加|禁止|仅限|保留|只读|只看|只给|只允许|只能|只分析|先别|do not\b|don't\b|never\b|only\b|keep\b|without\b)",RegexOptions.IgnoreCase);
    static readonly Regex clauses=new Regex(@"[^，,。；;！？!?\n]+");
    static readonly Regex verb=new Regex(@"^(?:帮我|麻烦|想让你|请你|请|把|给我|能不能|我想要|我想|先|再|然后|顺便|一下|看看|试试|去|做一个|做个|一个|一份|这个|那个|优化|修复|调整|分析|检查|设计|开发|添加|增加|实现|改进|解决|生成|制作|创建|写|说明|解释|整理|研究|调查|排查|规划|重构|找出|改写|翻译|总结|帮忙|\s)+");
    static readonly Regex quantity=new Regex(@"(?<![\w.])\d+(?:\.\d+)?\s*(?:ms\b|fps\b|秒钟?|分钟|小时|帧|毫秒|天|次|个|%|MB\b|GB\b)|[0-9]+\s*(?:秒钟?|分钟|小时|帧|毫秒|天|次|个|%|ms|fps)",RegexOptions.IgnoreCase);
    class Detail {
        public int offset;
        public string label,phrase;
        public Scene scene;
    }
    static string Label(string clause,Match hit,bool cn){
        string part=clause.Trim(' ','：',':','。','.');
        if(cn){
            part=verb.Replace(part,"");
            part=Regex.Split(part,@"(?:还是|找不到|打不开|不见了|太慢|有点|特别|怎么|为啥|为什么|的时候|之后|老是|经常|总是|突然|一直|非常|改成|变成|能不能|做成|一下|希望|[：:])")[0];
        }else part=Regex.Replace(part,@"^(?:please |fix |check |review |make |improve |optimize |the |can you )+","",RegexOptions.IgnoreCase);
        part=Regex.Replace(part,@"^(感觉|现在的|这个|那个|我觉得|的)+","");
        if(Regex.IsMatch(part,@"^(为了|就像|能不能|我|为什么|如何)|[（）(){}]|(还是|一直|的|和|很|在|后|前|让|能|就)$"))part="";
        if(part.Length>=2 && part.Length<=(cn?16:32) && !part.Contains("__") && (hit==null || part.Contains(hit.Value)))return part;
        if(hit!=null && !Regex.IsMatch(hit.Value,@"[_（）(){}]"))return hit.Value;
        var word=Regex.Match(part,cn?@"[\u3400-\u9fffA-Za-z0-9]{2,12}":@"[A-Za-z][a-zA-Z-]{2,}");
        return word.Success?word.Value:(cn?"刚才这件事":"this bit");
    }
    static List<Detail> Analyze(string mask,bool cn,out string limit,out string number){
        var list=new List<Detail>();
        limit=null;number=null;
        var seen=new HashSet<Scene>();
        Detail fallback=null;
        bool skip=false;
        foreach(Match m in clauses.Matches(mask)){
            string c=m.Value.Trim();
            if(c.Length==0)continue;
            if(boundary.IsMatch(c)){
                if(limit==null && !Regex.IsMatch(c,@"__|[（）(){}]") && c.Length<=32)limit=c.TrimEnd('.');
                skip=true;continue;
            }
            if(skip && Regex.IsMatch(c,@"^(?:以及|还有|或者|也不|更不|or |and )",RegexOptions.IgnoreCase))continue;
            skip=false;
            if(number==null && quantity.IsMatch(c) && !Regex.IsMatch(c,@"[0-9]_[0-9]"))number=quantity.Match(c).Value;
            if(fallback==null && c.Length>1 && !Regex.IsMatch(c,@"^(如果|要是|假如|when |if )",RegexOptions.IgnoreCase))
                fallback=new Detail{offset=m.Index,label=Label(c,null,cn),phrase=c};
            if(!cn || list.Count>=4)continue;
            Match best=null;Scene chosen=null;
            foreach(var sc in scenes){
                Match h=sc.cue.Match(c);
                if(!h.Success)continue;
                if(seen.Contains(sc))break;
                if(Regex.IsMatch(c.Substring(0,h.Index),@"(?:禁止|不要|不用|(?<!能)不能|无需|不动|不改|别再|不需要|不许)[^，。]*$"))continue;
                best=h;chosen=sc;break;
            }
            if(best==null)continue;
            list.Add(new Detail{offset=m.Index+best.Index,label=Label(c,best,true),phrase=c,scene=chosen});
            seen.Add(chosen);
        }
        if(list.Count==0)list.Add(fallback??new Detail{label=cn?"这个范围":"this scope",phrase=""});
        return list;
    }
    static string English(Detail d,bool end){
        string s=d.phrase,who=d.label;
        if(Regex.IsMatch(s,"load|speed|slow|performance|latency",RegexOptions.IgnoreCase))
            return end?"My hand's already on the next thing. Is the screen there with me, right then?":"I click, wait, start doubting the click, click again, and boom, both of them land. Bro, that little gap is brutal.";
        if(Regex.IsMatch(s,"animation|button|click|layout|interface",RegexOptions.IgnoreCase))
            return end?"That moment my finger comes off the mouse, I want to know what just happened.":"Picture me clicking once. If I have to lean in like a referee watching a slow-motion replay to see what moved, dude, what are we doing?";
        if(Regex.IsMatch(s,"bug|error|crash|disconnect",RegexOptions.IgnoreCase))
            return end?"Where's the very first moment it goes sideways?":"I can already picture it working perfectly the second somebody comes over to look at it. Then I sit back down and bang, there it is again.";
        return end?Pick("If I put the two side by side, where would you point first?","What jumps out when you actually get to that part?"):
            Pick("Imagine I read a whole page about "+who+" and I'm still sitting here going, okay, but what happens when I actually get to that bit?","I'm picturing "+who+" right now. You could give me the world's prettiest explanation and I'd still be pointing at the same spot going, dude, right here.");
    }
    // Recombine the actual trigger / symptom and requested change when the sentence supplies both.
    static string Situation(string clause){
        if(Regex.IsMatch(clause,@"__|[（）(){}]|不要|禁止|不许|别让|请勿|不希望|避免|防止|不得|不能|希望|应该|只要|如果|假如|就能"))return null;
        var symptom=Regex.Match(clause,@"^(?:现在|每次|为什么|怎么|我|只要我)*(.{2,18}?)(?:的时候|之后|以后|后|时|就)(?:就会|就|会|直接|突然|老是|总是)?(.{0,13}?(?:消失|不见|卡住|没反应|闪退|崩溃|跳回|清空|变空|报错|丢失|失效|错位|重置|黑屏|打滑|穿模|白屏|掉线|断开|断连).{0,6})$");
        if(symptom.Success){
            string cause=symptom.Groups[1].Value,effect=symptom.Groups[2].Value;
            return Pick("你给我把刚才那一下倒回去看，前一秒还好好的，"+cause+"，啪，"+effect+"。就中间那一帧，到底谁动了手脚啊，bro？","我跟你演一遍啊，第一步，"+cause+"。第二步？没有第二步了，"+effect+"。Chat，我这操作有这么大威力吗？","我就想看清楚「"+cause+"」和「"+effect+"」中间那一小段。左边进来的是这个，右边怎么给我吐出来这么个玩意儿？");
        }
        var change=Regex.Match(clause,@"(?:把|将)(.{1,18}?)(改成|换成|改为|替换成|调整为|变成)(.{1,18})$");
        if(change.Success){
            string a=change.Groups[1].Value,b=change.Groups[3].Value;
            return Pick("你把「"+a+"」跟「"+b+"」在脑子里切一下，来回切，bang，bang。我说的就是切过去那一瞬间的差别。","左边是「"+a+"」，右边是「"+b+"」，我手指头现在指着右边啊，bro。你要是转一圈回来又给我左边那个，我真的会笑。");
        }
        return null;
    }
    static string Reaction(Detail d,bool cn,bool end){
        if(!cn)return English(d,end);
        if(end && d.scene==null && Regex.IsMatch(d.phrase,@"(?:把|将).{1,18}?(改成|换成|改为|替换成|调整为|变成).{1,18}$"))return Pick("前后对上了，就这意思。","这下你知道我要的是哪一个了吧，chat？","就这个区别，right？");
        if(!end){string specific=Situation(d.phrase);if(specific!=null && (d.scene==null || rng.Next(4)!=0))return specific;}
        if(d.phrase.Length==0)return Pick("我都能想象那家伙把袖子一卷，准备顺手把隔壁几个活儿也包了。Bro，咱画的线就在这儿。","我最怕你说一句收到，然后兴冲冲地多干了半天，回来跟我说还附赠一堆惊喜。我哪儿敢拆这个盲盒啊，chat。");
                if(d.scene!=null){
            string line=Pick(end?d.scene.callbacks:d.scene.reactions).Replace("$",d.label);
            if(end)return line;
            string label=d.label;
            if(Regex.IsMatch(d.phrase,"为什么|怎么回事|排查|分析原因") && rng.Next(2)==0)
                return Pick("我想知道它是怎么走到这一步的，bro。","等会儿，倒回去想一下啊。","把刚出问题那一刻定格，right？")+line;
            if(Regex.IsMatch(d.phrase,"背包|库存") && d.phrase.Contains("搜索"))
                return Pick("我刚把东西塞进背包，转头搜名字，欸？我东西呢？你告诉我东西还在，让我自己一格一格找。那这搜索框是贴上去凑数的啊？","想象一下，东西就在背包第一排，我一搜它没了，清空搜索它又回来了。好好好，原来这个框是用来变魔术的。");
            if(Regex.IsMatch(d.phrase,"动画|动效") && Regex.IsMatch(d.phrase,"按钮|点击|按下"))
                return Pick(line,"我鼠标一按，按钮跟着往下一沉，一松，啪，回来。要是我都去点下一个了它还在表演上一段，bro，谢幕吧，观众已经走了。");
            if(Regex.IsMatch(d.phrase,"(?:打开|加载|首屏|启动).*(?:慢|卡|等)|速度太慢") && rng.Next(2)==0)
                return Pick("最搞的是我把鼠标挪回去准备再点一次，就差那么一点，啪，它出来了，我第二下正好点到别的地方。你说我这手是接着按还是悬在半空？",line);
            if(Regex.IsMatch(d.phrase,"模板|口头禅|废话|生硬") && rng.Next(2)==0)
                return Pick("比如我说背包满了，你就冲着那个背包来啊，bro，捡个苹果还得先开个仓库是怎么回事？我说车轮打滑，你就问我这辆车今天是不是穿着袜子在瓷砖上跑。","我说门打不开，你跟我说，兄弟我都拿到钥匙了，这门还想让我出示什么，出生证明吗？这才像真的在盯着那扇门发火啊。");
            return line;
        }
        string w=d.label;
        if(end)return Pick("我说的就是「"+w+"」，你站我这个位置想一下，最先会在意哪一块？","要是拿手指给我指一下，哪儿最能看出来「"+w+"」这件事有没有说到点上？","就「"+w+"」这一点，你把自己换到我要用它的那一刻，感觉就完全不一样了。");
        if(Regex.IsMatch(d.phrase,@"怎么|为啥|为什么|如何|解释|区别"))
            return Pick("就拿「"+w+"」来说，我要是听完一长串术语，转头遇到原来那个问题还得再问一遍，bro，那刚才我是听了个什么？","你就想象我把「"+w+"」写在白板上，我卡住的刚好就是中间那一下，前面还听得懂，啪，怎么一下就到结论了？");
        return Pick("就「"+w+"」这个事，我要是拿给隔壁那家伙看，他一通点头。好，我问他刚才哪儿最关键，他开始从头念标题了。Bro，标题我自己写的啊。","我跟你讲啊，光是「"+w+"」这几个字往那儿一摆，大家都说懂了。真到各自说自己理解的是什么，等一下，怎么每个人说的都是另一件事？","你想想看，我专门跑过来问你「"+w+"」，结果你从宇宙大爆炸给我讲起。兄弟，快进，快进，就跳到我指的这一段。");
    }
    static string Render(string input,string mask,bool cn,List<int> cuts){
        string limit,number;
        var topics=Analyze(mask,cn,out limit,out number);
        var main=topics[0];
        var sb=new StringBuilder();
        string call=Pick(VoiceData.calm);
        if(cn && Regex.IsMatch(main.phrase,@"(?:把|将).{1,18}?(改成|换成|改为|替换成|调整为|变成)"))sb.Append(Pick("Okay，眼睛看这儿，","等一下，chat，看我指的这两个东西啊。","Yo，我要改的地方就在这儿，","Bro，先把这俩分清楚，"));
        else if(cn && main.phrase.Length==0)sb.Append(Pick("Okay，先把边界划清楚，","Chat，听好啊，","Bro，手先别那么快，","Alright，咱们先说好，"));
        else if(cn)sb.Append(Pick(call+"，咱就说「"+main.label+"」这块啊，","Bro，等会儿，咱把「"+main.label+"」拿出来单说啊。","Okay，先看这儿，","Chat，你们跟我想一下这个画面啊，","Yo，lock in，我要讲的就是「"+main.label+"」这块。","Okay, look，来，咱们就说这件事，"));
        else sb.Append(Pick(call+". ","Bro, lock in. ","Chat, picture this. ","Okay, hold up. ","Yo, look at this. "));
        int pos=0;
        for(int i=0;i<topics.Count;i++){
            var d=topics[i];
            int cut=cuts.Find(x=>x>d.offset && x>pos);
            if(i+1<topics.Count && cut>topics[i+1].offset)cut=0;
            if(cut<=0 || d.scene==null || !cn)cut=input.Length;
            sb.Append(input,pos,cut-pos);
            pos=cut;
            if(!Regex.IsMatch(input.Substring(cut-1,1),@"[，,。！？.!?…；;]$"))sb.Append(cn?"。":".");
            if(!cn)sb.Append(" ");
            sb.Append(Reaction(d,cn,false));
            if(pos==input.Length)break;
            string next=mask.Substring(pos,Math.Min(60,mask.Length-pos));
            if(boundary.IsMatch(next))sb.Append(Pick("哦对，这句别漏了，","还有，听清楚啊，","先说好啊，","但是，hold on，"));
            else if(!Regex.IsMatch(next,@"^\s*(能不能|可以|同时|还有|另外|顺便|然后|再|但是|所以|也|而且|让|就像|这样|因为|为了)"))sb.Append(Pick("对了，","Okay，还有，","然后啊，",""));
        }
        if(pos<input.Length){
            sb.Append(input.Substring(pos));
            if(!Regex.IsMatch(input,@"[。！？.!?…]$"))sb.Append("。");
        }
        if(number!=null && cn && Regex.IsMatch(mask,Regex.Escape(number)+@"[^，。；！？]{0,6}(断开|断连|掉线)") && number.Contains("秒"))
            sb.Append(Pick("要真是每到 "+number+" 就断，那也太准时了吧，它是连着服务器还是连着个厨房定时器啊？","就那个 "+number+"，bro，我盯着秒针走到那一格都替这条连接紧张。"));
        else if(number!=null && cn)sb.Append(Pick("你看，刚才那个「"+number+"」，我说的就是这个数，别给我听成一个模模糊糊的差不多啊。","等下，"+number+"，对，我刚才特地把这个数拎出来讲的，bro。"));
        if(cn && limit!=null && Regex.IsMatch(limit,"不要改|不改|别改|不动|禁止修改|保持|不许改|保留") && Regex.IsMatch(limit,"接口|API",RegexOptions.IgnoreCase))sb.Append(Pick("还有，接口那条我可记着呢。前面刚 cook 完，回头发现所有调用它的家伙都站门口拿着旧钥匙进不去了，那就搞笑了。","重点是「"+limit+"」。里头厨师怎么颠锅我不管，外面点菜的人可还拿着原来那份菜单啊。"));
        else if(cn && limit!=null && Regex.IsMatch(limit,"只读|只分析|不要改|不改|只看|别改"))sb.Append(Pick("听清楚啊，「"+limit+"」。现在你是坐在解说席上跟我看回放的，别一激动自己冲下场了。","「"+limit+"」，我问你哪根管子漏水，你别等我回来连厨房都拆了，bro。"));
        else if(cn && limit!=null)sb.Append(Pick("刚才那句「"+limit+"」，对，那句也算数，别一进 cook 模式把它忘了。","就按我说的来，尤其是「"+limit+"」。我可太知道你们一上头能顺手多干多少事了，bro。","「"+limit+"」，chat，帮我记住这句啊，我都能想象它热情过头的样子了。"));
        else if(cn)sb.Append(Reaction(main,true,true));
        else sb.Append(" "+Reaction(main,false,true));
        sb.Append(cn?Pick(" Lock in."," 就这意思。"," You know what I mean?"," Okay，就这块。",""):Pick(" Lock in."," You know what I mean?"," Right?"," That's the bit, dude.",""));
        return sb.ToString();
    }
    public static string Run(string raw){
        string input=Regex.Replace(raw.Trim(),@"[\x00-\x1f]+"," ");
        string mask=protectedSpans.Replace(input,m=>new string('_',m.Length));
        bool cn=Regex.IsMatch(mask,@"[\u3400-\u9fff]") || (!Regex.IsMatch(mask,"[a-zA-Z]") && Regex.IsMatch(input,@"[\u3400-\u9fff]"));
        var cuts=Cuts(mask,cn);
        lock(rng){
            string output;
            int tries=0;
            do{thisRound.Clear();output=Render(input,mask,cn,cuts);}
            while(recent.Contains(output.GetHashCode()) && ++tries<12);
            lastPhrases.Clear();lastPhrases.UnionWith(thisRound);
            recent.Enqueue(output.GetHashCode());
            if(recent.Count>6)recent.Dequeue();
            return output;
        }
    }
}
