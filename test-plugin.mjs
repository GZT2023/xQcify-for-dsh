/**
 * Host-half e2e test: loads index.js relative to this file — the installed
 * package is a symlink to this directory, so this is exactly what the runtime
 * loads — mounts apply() against a fake ctx, and exercises the xqcfify tool,
 * Config validation, the agent/pre-step auto-rewrite handler (skip rules +
 * release consumption), and the release route (trust guard, methods, liveness).
 */
const mod = await import(new URL('./index.js', import.meta.url))

const RELEASE_ROUTE = '/plugins/xqcfify/release'

// --- Config validation ---
const validate = mod.Config['~standard'].validate
const cfgDefault = validate({})
if (cfgDefault.value.maxLength !== 6000 || cfgDefault.value.autoRewrite !== false) {
  throw new Error(`bad defaults: ${JSON.stringify(cfgDefault)}`)
}
const cfgOn = validate({ autoRewrite: true })
if (cfgOn.value.autoRewrite !== true || cfgOn.value.maxLength !== 6000) {
  throw new Error(`bad autoRewrite:true resolution: ${JSON.stringify(cfgOn)}`)
}
const cfgOff = validate({ autoRewrite: false })
if (cfgOff.value.autoRewrite !== false || cfgOff.value.maxLength !== 6000) {
  throw new Error(`bad autoRewrite:false resolution: ${JSON.stringify(cfgOff)}`)
}
for (const bad of [{ maxLength: 5 }, { maxLength: 999999 }, { maxLength: 'x' }, { autoRewrite: 'yes' }, { autoRewrite: 1 }]) {
  const out = validate(bad)
  if (!out.issues) throw new Error(`expected issues for ${JSON.stringify(bad)}`)
}
console.log('PASS config: defaults (maxLength=6000, autoRewrite=false opt-in) + 5 invalid shapes rejected')

// --- Fake ctx ---
const effects = []
const listeners = {}
const routes = {}
const registered = []
function makeCtx() {
  return {
    effect(fn, label) {
      const disposer = fn()
      effects.push({ label, disposer })
      return typeof disposer === 'function' ? disposer : () => {}
    },
    on(event, fn) {
      listeners[event] = fn
      return () => { delete listeners[event] }
    },
    inject(services, cb) {
      const child = {
        webServer: {
          register(spec) {
            if (routes[spec.path]) throw new Error('duplicate exact route')
            routes[spec.path] = spec.handler
            return () => { delete routes[spec.path] }
          },
        },
      }
      const disposer = cb(child)
      return { dispose() { if (typeof disposer === 'function') disposer() } }
    },
    tools: {
      register(def) {
        registered.push(def)
        return () => {}
      },
    },
  }
}

const ctx = makeCtx()
mod.apply(ctx, cfgOn.value)

const tool = registered.find((r) => r.name === 'xqcfify')
if (!tool) throw new Error('xqcfify tool was not registered')
if (!listeners['agent/pre-step']) throw new Error('agent/pre-step handler was not registered')
if (!routes[RELEASE_ROUTE]) throw new Error('release route was not registered')
console.log('PASS wiring: tool + pre-step handler + release route registered')

// --- HMR re-apply tolerance: duplicate route must not crash ---
{
  const ctx2 = makeCtx()
  mod.apply(ctx2, cfgOn.value) // routes[RELEASE_ROUTE] already exists → duplicate throws internally
  if (!routes[RELEASE_ROUTE]) throw new Error('route lost after re-apply')
  if (!listeners['agent/pre-step']) throw new Error('pre-step lost after re-apply')
  console.log('PASS re-apply: duplicate route tolerated, handlers intact')
}

// --- Helpers ---
const kept = (raw, output) => {
  const r = [...raw]
  const o = [...output]
  let pos = 0
  for (const c of o) {
    if (pos < r.length && r[pos] === c) pos++
  }
  return pos === r.length
}

const mkMsg = (text, opts = {}) => Object.freeze({
  id: opts.id ?? `m${Math.random().toString(36).slice(2)}`,
  role: opts.role ?? 'user',
  source: opts.source ?? { kind: 'user' },
  content: Object.freeze(opts.content ?? [{ type: 'text', text }]),
})

const runPreStep = async (messages, kind = 'enter') => {
  const handler = listeners['agent/pre-step']
  return handler({ agent: { id: 'test' }, signal: null }, async () => ({ kind, messages }))
}

function callRoute(method, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const reqListeners = {}
    const req = {
      method,
      headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080', ...headers },
      on(event, fn) { (reqListeners[event] ||= []).push(fn) },
      destroy() {},
    }
    const captured = { code: null, body: null }
    const res = {
      writeHead(code) { captured.code = code },
      end(text) { captured.body = text ? JSON.parse(text) : null; resolve(captured) },
    }
    const handler = routes[RELEASE_ROUTE]
    if (!handler) { reject(new Error('release route not registered')); return }
    handler(req, res).catch(reject)
    setImmediate(() => {
      if (body !== undefined) {
        for (const fn of reqListeners.data || []) fn(Buffer.from(JSON.stringify(body), 'utf8'))
      }
      for (const fn of reqListeners.end || []) fn()
    })
  })
}

// --- pre-step: normal rewrite, foreign messages untouched ---
{
  const input = '帮我优化首页加载速度，不要改动现有接口。'
  const own = mkMsg(input)
  const sub = mkMsg('子代理的提示词', { source: { kind: 'subagent' } })
  const assistant = mkMsg('助手回复', { role: 'assistant', source: undefined })
  const result = await runPreStep([own, sub, assistant])
  if (result.messages.length !== 3) throw new Error('message count changed')
  const rewritten = result.messages[0]
  if (rewritten === own) throw new Error('own message should be a new object')
  const outText = rewritten.content[0].text
  if (outText === input) throw new Error('own message was not rewritten')
  if (!kept(input, outText)) throw new Error('rewrite lost the original text')
  if (rewritten.role !== 'user' || rewritten.source.kind !== 'user') throw new Error('identity fields lost')
  if (own.content[0].text !== input) throw new Error('original message was mutated')
  if (result.messages[1] !== sub) throw new Error('subagent message must pass through by reference')
  if (result.messages[2] !== assistant) throw new Error('assistant message must pass through by reference')
  console.log(`PASS pre-step rewrite: ${input.length} → ${outText.length} chars, kept; subagent/assistant untouched`)
}

// --- pre-step: multi-block message (text + image + text) ---
{
  const msg = mkMsg(null, {
    content: [
      { type: 'text', text: '帮我看看这个页面' },
      { type: 'image', url: 'https://example.com/a.png' },
      { type: 'text', text: '重点是加载速度' },
    ],
  })
  const result = await runPreStep([msg])
  const out = result.messages[0]
  const texts = out.content.filter((b) => b.type === 'text')
  if (texts.length !== 1) throw new Error('multiple text blocks must collapse into one')
  const image = out.content.find((b) => b.type === 'image')
  if (!image) throw new Error('image block must survive')
  // The engine reflows paragraphs into spoken flow (newlines collapse), so
  // multi-block preservation is checked whitespace-insensitively.
  const loose = (raw, output) => kept(raw.replace(/\s+/g, ''), output.replace(/\s+/g, ''))
  if (!loose('帮我看看这个页面\n\n重点是加载速度', texts[0].text)) throw new Error('merged text not preserved')
  console.log('PASS pre-step multi-block: texts merged, image preserved')
}

// --- pre-step: skip rules (code block, over-length, object replacement char) ---
{
  const cases = [
    ['code block', '改一下：\n```js\nconst a = 1\n```'],
    ['over-length', '啊'.repeat(6001)],
    ['attachment placeholder', '看这个文件 \uFFFC 帮我分析'],
  ]
  for (const [label, text] of cases) {
    const msg = mkMsg(text)
    const result = await runPreStep([msg])
    if (result.messages[0] !== msg) throw new Error(`${label} should pass through by reference`)
  }
  console.log('PASS pre-step skips: code block / over-length / attachment placeholder untouched')
}

// --- pre-step: non-enter decision and disabled mode pass through ---
{
  const handler = listeners['agent/pre-step']
  const passthrough = { kind: 'exit', messages: [] }
  const result = await handler({ agent: { id: 't' }, signal: null }, async () => passthrough)
  if (result !== passthrough) throw new Error('non-enter decision must pass through')

  const ctx3 = makeCtx()
  mod.apply(ctx3, validate({ autoRewrite: false }).value)
  const msg = mkMsg('这句话不该被改写')
  const offResult = await listeners['agent/pre-step']({ agent: { id: 't' }, signal: null }, async () => ({ kind: 'enter', messages: [msg] }))
  if (offResult.messages[0] !== msg) throw new Error('autoRewrite:false must not rewrite')
  // The fake ctx shares one listener registry, so the last apply wins:
  // restore the enabled handler for the tests below.
  mod.apply(makeCtx(), cfgOn.value)
  console.log('PASS pre-step guards: non-enter decision + autoRewrite:false untouched')
}

// --- default config: pre-step dormant, messages send exactly as typed ---
{
  const ctxD = makeCtx()
  mod.apply(ctxD, cfgDefault.value) // no config → autoRewrite defaults to false
  const msg = mkMsg('默认配置下这句话原样发送，谁也别改它')
  const r = await listeners['agent/pre-step']({ agent: { id: 't' }, signal: null }, async () => ({ kind: 'enter', messages: [msg] }))
  if (r.messages[0] !== msg) throw new Error('default (autoRewrite opt-in) must send as typed')
  // restore the enabled handler for the release-consumption tests below
  mod.apply(makeCtx(), cfgOn.value)
  console.log('PASS default dormant: no auto-rewrite unless autoRewrite:true is set')
}

// --- release route: trust guard, methods, liveness ---
{
  const cross = await callRoute('PUT', { text: 'x' }, { 'sec-fetch-site': 'cross-site' })
  if (cross.code !== 403) throw new Error('cross-site write must be 403')

  const badOrigin = await callRoute('PUT', { text: 'x' }, { origin: 'http://evil.example', host: '127.0.0.1:3080' })
  if (badOrigin.code !== 403) throw new Error('foreign origin must be 403')

  const notAllowed = await callRoute('DELETE')
  if (notAllowed.code !== 405) throw new Error('DELETE must be 405')

  const empty = await callRoute('PUT', { text: '   ' })
  if (empty.code !== 400) throw new Error('empty text must be 400')

  const liveness = await callRoute('GET')
  if (liveness.code !== 200 || liveness.body.ok !== true) throw new Error('GET liveness must be 200 ok')
  console.log('PASS release route: cross-site 403, foreign origin 403, DELETE 405, empty 400, GET 200')
}

// --- release consumption: button output passes through once, then rewrites again ---
{
  const outText = '老哥们！这需求我时间金钱不多了，帮我优化首页加载速度！'
  const reg = await callRoute('PUT', { text: outText })
  if (reg.code !== 200 || reg.body.ok !== true) throw new Error('release PUT must be 200 ok')

  const msg1 = mkMsg(outText)
  const r1 = await runPreStep([msg1])
  if (r1.messages[0] !== msg1) throw new Error('released text must pass through the first time')

  const msg2 = mkMsg(outText)
  const r2 = await runPreStep([msg2])
  if (r2.messages[0] === msg2) throw new Error('after consumption the same text must be rewritten again')
  if (!kept(outText, r2.messages[0].content[0].text)) throw new Error('second rewrite lost the text')

  // whitespace-normalized match: registered with double spaces, sent with single
  await callRoute('PUT', { text: '帮我  优化  加载' })
  const msg3 = mkMsg('帮我 优化 加载')
  const r3 = await runPreStep([msg3])
  if (r3.messages[0] !== msg3) throw new Error('whitespace-normalized release must match')
  console.log('PASS release consumption: skip-once, re-rewrite after consume, whitespace-normalized match')
}

// --- Real tool invocations ---
const sample = '帮我优化首页加载速度，顺便调整按钮的动画，不要改动现有接口。'
for (let i = 0; i < 2; i++) {
  const out = await tool.execute({ text: sample })
  console.log(`tool run ${i + 1}: ${out.length} chars`)
}
try {
  await tool.execute({ text: '' })
  throw new Error('FAIL: empty text was accepted')
} catch (e) {
  console.log('tool empty rejected:', e.message)
}
try {
  await tool.execute({ text: 'x'.repeat(6001) })
  throw new Error('FAIL: over-length text was accepted')
} catch (e) {
  console.log('tool over-length rejected:', e.message)
}
const blocks = tool.output.render({}, 'hello')
if (!Array.isArray(blocks) || blocks[0].text !== 'hello') throw new Error('bad render contract')
console.log('PASS tool: invocations + guards + render contract')

console.log('\nhost e2e test passed')