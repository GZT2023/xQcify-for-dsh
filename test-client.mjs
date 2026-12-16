/**
 * Client-half logic test: simulates the browser module environment, loads
 * the GENERATED client.js, mounts apply() against mock ctx, and exercises
 * the input-left pill's autonomous decision paths (rewrite, 换一版 repeat,
 * empty / code-block / busy / over-length refusals), the host release
 * registration, and the HMR re-apply guard.
 */

// --- Browser module loader sink ---
let registration = null
globalThis.window = {
  __ModuleLoader__: { load(reg) { registration = reg } },
}

// --- fetch stub: records release registrations instead of hitting the network ---
const releaseCalls = []
globalThis.fetch = async (url, opts) => {
  releaseCalls.push({ url, opts })
  return { ok: true }
}

// --- Minimal React stub ---
// useRef returns pool-backed objects so a re-render of the "same instance"
// sees the same refs, mirroring React semantics across renders.
const hintCalls = []
let refPool = []
let refIndex = 0
function resetInstance() {
  refPool = []
  refIndex = 0
  hintCalls.length = 0
  releaseCalls.length = 0
}
const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity) }
  },
  useState(initial) {
    return [initial, (value) => hintCalls.push(value)]
  },
  useRef(initial) {
    if (refIndex >= refPool.length) refPool.push({ current: initial })
    return refPool[refIndex++]
  },
  useEffect() {
    // Effects not run here; cleanup registration is irrelevant to logic tests.
  },
}

await import('./client.js')
if (registration === null) throw new Error('client.js did not register into __ModuleLoader__')
if (registration.id !== '@local/xqcfify') throw new Error(`unexpected module id: ${registration.id}`)

const plugin = registration.factory((spec) => {
  if (spec === 'react') return React
  throw new Error(`unexpected require: ${spec}`)
})
if (!Array.isArray(plugin.inject) || !plugin.inject.includes('slots')) {
  throw new Error('plugin must declare inject including slots')
}

// --- Mock ctx ---
const localeDicts = {}
const slotEntries = []
function makeCtx() {
  return {
    get(name) {
      if (name === 'locale') {
        return {
          register(ns, locale, dict) { localeDicts[`${ns}|${locale}`] = dict },
          bind(ns) { return (key) => `${ns}:${key}` },
        }
      }
      return undefined
    },
    effect(fn, label) {
      const dispose = fn()
      const normalized = typeof dispose === 'function' ? dispose : () => {}
      return normalized
    },
    slots: {
      // Real semantics: register() performs the registration and returns a
      // disposer; the inject callback returns a disposer or an iterable of them.
      inject(key, fn) {
        const result = fn()
        const disposers = typeof result === 'function' ? [result] : [...result]
        return () => { for (const dispose of disposers) dispose() }
      },
      register(options, component) {
        let disposed = false
        const entry = { options, component, isDisposed: () => disposed }
        slotEntries.push(entry)
        return () => { disposed = true }
      },
    },
  }
}

const ctx = makeCtx()
plugin.apply(ctx)

// --- Assertions: registration ---
if (!localeDicts['@local/xqcfify|zh'] || !localeDicts['@local/xqcfify|en']) {
  throw new Error('locale dictionaries not registered for zh and en')
}
for (const loc of ['zh', 'en']) {
  const dict = localeDicts[`@local/xqcfify|${loc}`]
  for (const key of ['button.label', 'button.tooltip', 'hint.empty', 'hint.plain', 'hint.busy', 'hint.done', 'hint.failed']) {
    if (typeof dict[key] !== 'string' || dict[key] === '') throw new Error(`dict ${loc} missing ${key}`)
  }
}
const dockEntry = slotEntries.find((e) => e.options.name === 'conversation.input.left')
if (!dockEntry) throw new Error('no conversation.input.left entry registered')
if (dockEntry.options.id !== 'xqcfify' || dockEntry.options.locale !== '@local/xqcfify') {
  throw new Error(`unexpected dock options: ${JSON.stringify(dockEntry.options)}`)
}
if (typeof dockEntry.options.label !== 'function' || dockEntry.options.label() !== '@local/xqcfify:button.label') {
  throw new Error('label thunk must resolve through the bound locale namespace')
}
console.log(`PASS registration: locale dicts (zh+en, 7 keys) + input.left entry (id=xqcfify, order=${dockEntry.options.order}, label thunk ok)`)

// --- Mock slot props ---
function makeProps(initialDraft, phase) {
  const state = { draft: initialDraft, phase: phase || 'plain', draftRev: 0 }
  const setDraftCalls = []
  return {
    state,
    props: {
      useInput: (selector) => selector(state),
      inputActions: { setDraft(text) { setDraftCalls.push(text) } },
      t: (key) => key,
    },
    setDraftCalls,
  }
}

function findButton(tree) {
  if (tree.type === 'button') return tree
  for (const child of tree.children || []) {
    if (child && typeof child === 'object' && child.type) {
      const found = findButton(child)
      if (found) return found
    }
  }
  return null
}

function kept(raw, output) {
  const r = [...raw]
  const o = [...output]
  let pos = 0
  for (const c of o) {
    if (pos < r.length && r[pos] === c) pos++
  }
  return pos === r.length
}

const INPUT = '帮我优化首页加载速度，不要改动现有接口。'

// --- Path 1: normal rewrite + release registration ---
{
  resetInstance()
  const m = makeProps(INPUT)
  const button = findButton(dockEntry.component(m.props))
  if (!button) throw new Error('no button rendered')
  button.props.onClick()
  if (m.setDraftCalls.length !== 1) throw new Error('expected exactly one setDraft call')
  const out = m.setDraftCalls[0]
  if (!kept(INPUT, out)) throw new Error('input not preserved')
  if (out.length <= INPUT.length) throw new Error('output not longer than input')
  if (!hintCalls.includes('hint.done')) throw new Error('expected hint.done flash')
  if (releaseCalls.length !== 1) throw new Error('expected one release registration')
  const call = releaseCalls[0]
  if (call.url !== '/plugins/xqcfify/release') throw new Error(`wrong release route: ${call.url}`)
  if (call.opts.method !== 'PUT') throw new Error('release must be a PUT')
  const body = JSON.parse(call.opts.body)
  if (body.text !== out) throw new Error('release text must be the engine output')
  console.log(`PASS rewrite: ${INPUT.length} → ${out.length} chars, kept, hint.done, release registered`)

  // --- Path 2: 换一版 — same instance, draft becomes previous output ---
  m.state.draft = out
  const button2 = findButton(dockEntry.component(m.props))
  button2.props.onClick()
  if (m.setDraftCalls.length !== 2) throw new Error('expected second setDraft call')
  const out2 = m.setDraftCalls[1]
  if (!kept(INPUT, out2)) throw new Error('repeat version lost the original')
  if (out2 === out) console.log('WARN repeat produced identical output (allowed: stochastic engine)')
  if (!hintCalls.includes('hint.done')) throw new Error('expected hint.done on repeat')
  if (releaseCalls.length !== 2) throw new Error('repeat must register the new output too')
  console.log(`PASS repeat (换一版): regenerated from original, ${out2.length} chars, release re-registered`)
}

// --- Path 3: empty draft ---
{
  resetInstance()
  const m = makeProps('   ')
  findButton(dockEntry.component(m.props)).props.onClick()
  if (!hintCalls.includes('hint.empty')) throw new Error('expected hint.empty for blank draft')
  if (m.setDraftCalls.length !== 0) throw new Error('setDraft must not be called for empty draft')
  if (releaseCalls.length !== 0) throw new Error('no release for empty draft')
  console.log('PASS empty refusal: hint.empty, no setDraft, no release')
}

// --- Path 4: code block ---
{
  resetInstance()
  const m = makeProps('帮我改一下这个：\n```js\nconst a = 1\n```')
  findButton(dockEntry.component(m.props)).props.onClick()
  if (!hintCalls.includes('hint.plain')) throw new Error('expected hint.plain for code block')
  if (m.setDraftCalls.length !== 0) throw new Error('setDraft must not be called for code block')
  console.log('PASS code-block refusal: hint.plain, no setDraft')
}

// --- Path 5: busy phase ---
{
  resetInstance()
  const m = makeProps('随便一句话', 'submitting')
  findButton(dockEntry.component(m.props)).props.onClick()
  if (!hintCalls.includes('hint.busy')) throw new Error('expected hint.busy while submitting')
  if (m.setDraftCalls.length !== 0) throw new Error('setDraft must not be called while busy')
  console.log('PASS busy refusal: hint.busy, no setDraft')
}

// --- Path 6: over-length draft ---
{
  resetInstance()
  const m = makeProps('啊'.repeat(6001))
  findButton(dockEntry.component(m.props)).props.onClick()
  if (!hintCalls.includes('hint.plain')) throw new Error('expected hint.plain for over-length draft')
  console.log('PASS over-length refusal: hint.plain')
}

// --- Path 7: HMR guard — a second apply disposes the previous instance ---
{
  const entriesBefore = slotEntries.length
  const ctx2 = makeCtx()
  plugin.apply(ctx2)
  if (slotEntries.length !== entriesBefore + 1) throw new Error('re-apply must register exactly one new entry')
  for (let i = 0; i < entriesBefore; i += 1) {
    if (!slotEntries[i].isDisposed()) throw new Error('re-apply did not dispose the previous instance')
  }
  console.log('PASS HMR guard: re-apply disposed the previous instance, no double registration')
}

console.log('\nclient logic test passed')