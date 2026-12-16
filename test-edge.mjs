/**
 * Edge-case battery: English path, mixed text, control-char sanitizing,
 * exact maxLength boundary, whitespace-only rejection, emoji, and the
 * recent-queue anti-repetition behavior across consecutive calls.
 */
import { rewrite } from './engine.js'

let failures = 0
function check(name, cond, extra = '') {
  if (cond) console.log(`PASS ${name}${extra ? ' :: ' + extra : ''}`)
  else { failures++; console.log(`FAIL ${name}${extra ? ' :: ' + extra : ''}`) }
}

function kept(raw, output) {
  // Code-point subsequence (correct for surrogate pairs like emoji).
  const r = [...raw]
  const o = [...output]
  let pos = 0
  for (const c of o) {
    if (pos < r.length && r[pos] === c) pos++
  }
  return pos === r.length
}

// 1. English-only input (cn=false path)
const en = 'Please fix the animation, keep the interface intact. Do not commit.'
const enOut = rewrite(en)
check('english kept', kept(en, enOut))
check('english long', enOut.length > en.length + 70, `${enOut.length} chars`)
check('english no CJK reaction', !/[\u3400-\u9fff]/.test(enOut), enOut.slice(0, 60) + '...')

// 2. Mixed Chinese/English
const mixed = '帮我 fix the 加载速度，keep the API intact，不要 commit。'
const mixedOut = rewrite(mixed)
check('mixed kept', kept(mixed, mixedOut))
check('mixed long', mixedOut.length > mixed.length + 70, `${mixedOut.length} chars`)

// 3. Control characters sanitized (newlines/tabs become spaces, none survive)
const ctrl = '第一行\n第二行\t第三行\r\n结束。'
const ctrlOut = rewrite(ctrl)
check('no control chars out', !/[\x00-\x1f]/.test(ctrlOut))
check('newlines sanitized', !ctrlOut.includes('\n') && !ctrlOut.includes('\t'))

// 4. Exactly maxLength (6000) accepted
const base = '帮我优化一下首页的加载速度，顺便调整按钮的动画，不要改动现有接口。'
const exact = base.repeat(Math.ceil(6000 / base.length)).slice(0, 6000)
const exactOut = rewrite(exact)
check('exact 6000 kept', kept(exact, exactOut))
check('exact 6000 expanded', exactOut.length >= 6000, `${exactOut.length} chars`)

// 5. Whitespace-only input collapses to empty (tool layer rejects; engine returns something)
const wsOut = rewrite('   \n\t  ')
check('whitespace input safe', typeof wsOut === 'string' && wsOut.length > 0, `${wsOut.length} chars`)

// 6. Emoji survives
const emoji = '优化一下 🎉 的加载速度，别改动接口 ✨。'
const emojiOut = rewrite(emoji)
check('emoji kept', emojiOut.includes('🎉') && emojiOut.includes('✨'))
check('emoji kept subsequence', kept(emoji, emojiOut))

// 7. Anti-repetition: 8 consecutive calls must all differ (recent queue holds 6)
const seq = []
for (let i = 0; i < 8; i++) seq.push(rewrite('把柚子汽水换成冰镇乌龙茶'))
check('8 consecutive calls distinct', new Set(seq).size === 8, `distinct ${new Set(seq).size}/8`)

// 8. 30 calls still yield >=10 variants (upstream variation guarantee)
const many = new Set()
for (let i = 0; i < 30; i++) many.add(rewrite('打开仓库后装备栏消失了，先别改代码。'))
check('30 calls >=10 variants', many.size >= 10, `distinct ${many.size}/30`)

console.log(failures === 0 ? '\nall edge cases passed' : `\n${failures} failures`)
process.exit(failures === 0 ? 0 : 1)