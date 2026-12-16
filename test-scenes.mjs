/**
 * Scene coverage test: every one of the 23 scene templates gets a sample
 * sentence; each is rewritten 12 times and must (a) keep the input verbatim,
 * (b) be long enough, and (c) surface at least one fragment of the intended
 * scene's own reactions/callbacks — proving the scene was actually matched.
 */
import { sceneDefs } from './scenes-data.js'
import { rewrite } from './engine.js'

/** Fragments of a |-joined string, cut at the '$' label placeholder. */
function fragments(joined) {
  const out = []
  for (const part of joined.split('|')) {
    const cut = part.indexOf('$')
    const prefix = cut >= 0 ? part.slice(0, cut) : part
    if (prefix.length >= 4) out.push(prefix)
  }
  return out
}

function kept(raw, output) {
  let pos = 0
  for (const c of output) {
    if (pos < raw.length && raw[pos] === c) pos++
  }
  return pos === raw.length
}

// One sample sentence per scene, in sceneDefs order. Each avoids the cues of
// every earlier scene so the intended scene is the first match.
const samples = [
  '帮我规划三天两夜的行程，推荐几个景点。',                 // 1 旅游
  '登录失败太多次了，验证码也收不到。',                     // 2 表单
  '存档丢了，备份也恢复不了。',                             // 3 存档
  '这提示词太模板化了，全是套话和口头禅，改写一下。',       // 4 模板化
  '点了一下按钮，图标就不见了，面板也点不到。',             // 5 按钮消失
  '首屏加载太慢，打开页面等半天。',                         // 6 加载
  '按钮的过渡动画不丝滑，缓动很生硬。',                     // 7 动效
  '快捷键的交互不太顺手，拖拽也不跟手。',                   // 8 按钮
  '帧率掉帧，卡顿明显，内存也涨。',                         // 9 掉帧
  'WebSocket 连接超时，老是掉线重连。',                     // 10 断开
  '程序崩溃闪退，还白屏，帮我排查修复。',                   // 11 报错
  '深色模式的对比度不舒服，颜色太刺眼。',                   // 12 配色
  '首页布局乱，弹窗也挡，侧边栏菜单找不着。',               // 13 布局
  '赛车游戏的刹车手感不对，漂移很飘。',                     // 14 赛车
  '运镜视角很奇怪，相机跟丢目标。',                         // 15 镜头
  '关卡的玩法不行，怪物战斗很单调。',                       // 16 地图
  '音效和音乐不同步，音量耳机都怪。',                       // 17 音效
  'Excel 报表的数据趋势看不出来。',                         // 18 表格
  '搜索筛选不好用，排序也乱。',                             // 19 搜索
  '帮我把这段文案润色成邮件，故事台词也顺一下。',           // 20 翻译
  '重构这个模块的代码，接口逻辑要清楚。',                   // 21 重构
  '帮我设计一张海报，再画个封面。',                         // 22 设计
  '两个方案怎么选？推荐一下优缺点。',                       // 23 对比
]

let failures = 0
for (let i = 0; i < sceneDefs.length; i++) {
  const scene = sceneDefs[i]
  const input = samples[i]
  const frags = [...fragments(scene.reactions), ...fragments(scene.callbacks)]
  const hits = new Set()
  let shortestOk = true
  let keptOk = true
  for (let run = 0; run < 12; run++) {
    const out = rewrite(input)
    if (!kept(input, out)) keptOk = false
    if (out.length <= input.length + 70) shortestOk = false
    for (const f of frags) if (out.includes(f)) hits.add(f)
  }
  const ok = keptOk && shortestOk && hits.size >= 1
  if (!ok) failures++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} scene ${String(i + 1).padStart(2)} ` +
    `kept=${keptOk} len=${shortestOk} frags=${hits.size}/${frags.length} :: ${input}`,
  )
}

console.log(failures === 0 ? '\nall 23 scenes matched' : `\n${failures} scene failures`)
process.exit(failures === 0 ? 0 : 1)