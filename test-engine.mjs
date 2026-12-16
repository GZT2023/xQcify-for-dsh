/**
 * Port of upstream Tests.cs assertions, run against the JS engine.
 * Checks: input kept verbatim, parentheses untouched, no control chars,
 * protected spans preserved, output long enough, >=10 distinct variants,
 * and the special-case behaviors (duration, API guard, voice input, change value).
 */
import { rewrite } from './engine.js'

let failures = 0
function assert(cond, note) {
  if (!cond) {
    failures++
    console.error('FAIL:', note)
  }
}

/** Is every code point of `raw` present as a subsequence of `output`? */
function kept(raw, output) {
  const r = [...raw]
  const o = [...output]
  let pos = 0
  for (const c of o) {
    if (pos < r.length && r[pos] === c) pos++
  }
  return pos === r.length
}

const sample = '帮我优化一下首页的加载速度，顺便调整按钮的动画，不要改动现有接口。'
const spoken = '语音输入的提示词读起来有点生硬，请改写得更自然。'
const tests = [
  sample,
  spoken,
  '保留原文（包括标点，不能丢），调用 fn(a, b)，不要提交。',
  '检查 C:\\src\\App.cs，保留“优化一下，别改掉这句话”，不要提交 Git。',
  '如果测试失败，就停止部署。只读检查，禁止写入。',
  '检查 `fn(a, b, c)` 和 https://example.com/a,b?x=12.6，最多处理 3,000 条。',
  'Please fix the animation, keep the interface intact. Do not commit.',
  '优化性能',
  '改写提示词',
]
const protectedParts = [
  '不要改动现有接口',
  'C:\\src\\App.cs',
  '“优化一下，别改掉这句话”',
  '不要提交 Git',
  '如果测试失败，就停止部署。',
  '`fn(a, b, c)`',
  'https://example.com/a,b?x=12.6',
  '3,000',
  'Do not commit.',
]

for (const raw of tests) {
  const set = new Set()
  for (let i = 0; i < 100; i++) {
    const r = rewrite(raw)
    assert(kept(raw, r), `input lost: ${raw}`)
    for (const mark of ['（', '）', '(', ')']) {
      assert(raw.split(mark).length === r.split(mark).length, `added parentheses: ${raw}`)
    }
    assert(!/[\x00-\x1f]/.test(r), 'control chars')
    for (const part of protectedParts) {
      if (raw.includes(part)) assert(r.includes(part), `protected lost: ${part}`)
    }
    assert(r.length > raw.length + 70, `too short: ${r}`)
    set.add(r)
  }
  assert(set.size >= 10, `variation: only ${set.size} distinct for ${raw}`)
  const avg = [...set].reduce((a, x) => a + x.length, 0) / set.size
  console.log(`length ${raw.length} -> avg ${avg.toFixed(0)} distinct ${set.size}`)
}

for (let i = 0; i < 80; i++) {
  const net = rewrite('排查 WebSocket 在 60 秒后断开，只分析，不改代码。')
  assert(net.split('60 秒').length >= 3, 'duration missing')
  const mixed = rewrite(sample)
  assert(mixed.includes('厨师') || mixed.includes('钥匙'), 'guard lost')
  const speech = rewrite(spoken)
  assert(!speech.includes('耳朵') && !speech.includes('音效'), 'voice input mistaken for audio')
  const specific = rewrite('把柚子汽水换成冰镇乌龙茶')
  assert(specific.includes('「冰镇乌龙茶」'), 'missing new value')
}

console.log('--- 把柚子汽水换成冰镇乌龙茶 ---')
console.log(rewrite('把柚子汽水换成冰镇乌龙茶'))
console.log('--- 打开仓库后装备栏消失了，先别改代码。 ---')
console.log(rewrite('打开仓库后装备栏消失了，先别改代码。'))

// Long-input sanity (C# uses 100 iterations; 20 keeps the port test quick).
const large = sample.repeat(240).slice(0, 6000)
const t0 = Date.now()
for (let i = 0; i < 20; i++) assert(kept(large, rewrite(large)), 'long input lost')
console.log(`6000 avg ms ${((Date.now() - t0) / 20).toFixed(1)}`)

if (failures) {
  console.error(`${failures} assertion failures`)
  process.exit(1)
}
console.log('all assertions passed')