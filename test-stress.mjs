/**
 * Stress test: 500 consecutive rewrites across all 23 scene samples plus the
 * standard battery inputs. Verifies no exceptions, input preservation,
 * minimum length, and reports throughput.
 */
import { sceneDefs } from './scenes-data.js'
import { rewrite } from './engine.js'

const samples = [
  '帮我规划三天两夜的行程，推荐几个景点。',
  '登录失败太多次了，验证码也收不到。',
  '存档丢了，备份也恢复不了。',
  '这提示词太模板化了，全是套话和口头禅，改写一下。',
  '点了一下按钮，图标就不见了，面板也点不到。',
  '首屏加载太慢，打开页面等半天。',
  '按钮的过渡动画不丝滑，缓动很生硬。',
  '快捷键的交互不太顺手，拖拽也不跟手。',
  '帧率掉帧，卡顿明显，内存也涨。',
  'WebSocket 连接超时，老是掉线重连。',
  '程序崩溃闪退，还白屏，帮我排查修复。',
  '深色模式的对比度不舒服，颜色太刺眼。',
  '首页布局乱，弹窗也挡，侧边栏菜单找不着。',
  '赛车游戏的刹车手感不对，漂移很飘。',
  '运镜视角很奇怪，相机跟丢目标。',
  '关卡的玩法不行，怪物战斗很单调。',
  '音效和音乐不同步，音量耳机都怪。',
  'Excel 报表的数据趋势看不出来。',
  '搜索筛选不好用，排序也乱。',
  '帮我把这段文案润色成邮件，故事台词也顺一下。',
  '重构这个模块的代码，接口逻辑要清楚。',
  '帮我设计一张海报，再画个封面。',
  '两个方案怎么选？推荐一下优缺点。',
  'Please fix the animation, keep the interface intact. Do not commit.',
  '帮我优化一下首页的加载速度，顺便调整按钮的动画，不要改动现有接口。',
]

function kept(raw, output) {
  const r = [...raw]
  const o = [...output]
  let pos = 0
  for (const c of o) {
    if (pos < r.length && r[pos] === c) pos++
  }
  return pos === r.length
}

let errors = 0
let lost = 0
let short = 0
const t0 = performance.now()
const N = 500
for (let i = 0; i < N; i++) {
  const input = samples[i % samples.length]
  try {
    const out = rewrite(input)
    if (!kept(input, out)) lost++
    if (out.length <= input.length + 70) short++
  } catch (e) {
    errors++
    console.error(`ERROR on sample ${i % samples.length}:`, e.message)
  }
}
const ms = performance.now() - t0

console.log(`runs=${N} errors=${errors} lost=${lost} short=${short}`)
console.log(`total ${ms.toFixed(0)} ms, avg ${(ms / N).toFixed(2)} ms/run`)
console.log(`scene count=${sceneDefs.length}`)
const ok = errors === 0 && lost === 0 && short === 0
console.log(ok ? 'stress test passed' : 'stress test FAILED')
process.exit(ok ? 0 : 1)