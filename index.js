/**
 * xQcify for DSH — native Host plugin ported from xQcify-for-Codex
 * (https://github.com/wishlessable/xQcify-for-Codex, MIT).
 *
 * One local engine, two native faces:
 * 1. The `xqcfify` agent tool — the agent calls it and the user decides what
 *    to send.
 * 2. `agent/pre-step` auto-rewrite — OPT-IN. Off by default: messages send
 *    exactly as typed unless `autoRewrite: true` is set in config. When enabled,
 *    every user-typed message is rewritten locally before the turn starts (no
 *    model call, no network). The composer button registers its output on the
 *    release route so pre-step sends it as it stands instead of rewriting twice.
 *    The pre-step interception pattern is borrowed from dsh-prompt-hardener
 *    (MIT, ffyfox).
 */
import { rewrite } from './engine.js'

export const name = 'xqcfify'
export const inject = ['tools']

/**
 * Config knobs.
 *
 * A hand-written standard-schema instead of `@deepseek-ai/schemastery`: the
 * bundle is linked from this workspace, and bare specifiers resolve from the
 * real path, where the harness packages are not installed. Cordis throws on
 * ANY truthy `issues` (even `[]`), so `issues` must be omitted when valid.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'xqcfify-dsh',
    validate(value) {
      const resolved = { ...(value ?? {}) }
      if (resolved.maxLength === undefined) resolved.maxLength = 6000
      // Opt-in: messages send exactly as typed unless autoRewrite is enabled.
      if (resolved.autoRewrite === undefined) resolved.autoRewrite = false
      if (!Number.isInteger(resolved.maxLength) || resolved.maxLength < 100 || resolved.maxLength > 20000) {
        return { issues: [{ message: 'maxLength must be an integer between 100 and 20000' }] }
      }
      if (typeof resolved.autoRewrite !== 'boolean') {
        return { issues: [{ message: 'autoRewrite must be a boolean' }] }
      }
      return { value: resolved }
    },
  },
}

const DESCRIPTION =
  'Rewrite the user\'s plain-text requirement into a long, rambling xQc-style stream-of-consciousness monologue '
  + '(xQc 直播口述风格), fully offline via a local rule engine with 23 Chinese scene templates. '
  + 'The original text is preserved verbatim inside the rewrite; quoted literals, file paths, URLs, numbers, and '
  + 'restrictions are kept intact. Call the tool repeatedly with the same text to generate different variants. '
  + 'Use when the user asks to "xQcify", 扩写 or 口述化 a prompt, or wants it rewritten in xQc\'s spoken style. '
  + 'Feed plain prose only (no code blocks); text longer than maxLength UTF-16 units is rejected.'

const PARAMETERS = {
  type: 'object',
  properties: {
    text: {
      type: 'string',
      description: 'Plain requirement text to rewrite (≤ maxLength UTF-16 units; avoid code blocks, rich text, and attachment references).',
    },
  },
  required: ['text'],
}

const OUTPUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: value }],
}

/* ─────────────────── message helpers (same semantics as dsh-prompt-hardener) ─────────────────── */

/**
 * Concatenate a message's text blocks; null when there is no text to rewrite.
 * @param {object} message the pre-step message.
 * @returns {{ text: string, indexes: number[] } | null} merged text and block indexes.
 */
function collectText(message) {
  const content = message && Array.isArray(message.content) ? message.content : null
  if (content === null) return null
  const indexes = []
  const parts = []
  for (let i = 0; i < content.length; i += 1) {
    const block = content[i]
    if (block && block.type === 'text' && typeof block.text === 'string') {
      indexes.push(i)
      parts.push(block.text)
    }
  }
  if (indexes.length === 0) return null
  const text = parts.join('\n\n')
  if (text.trim().length === 0) return null
  return { text, indexes }
}

/**
 * A NEW frozen message with the first text block replaced and the rest dropped.
 * @param {object} message the original (frozen) message.
 * @param {{ text: string, indexes: number[] }} collected collectText result.
 * @param {string} rewritten the replacement text.
 * @returns {object} the new message.
 */
function replaceText(message, collected, rewritten) {
  const first = collected.indexes[0]
  const drop = new Set(collected.indexes.slice(1))
  const content = []
  for (let i = 0; i < message.content.length; i += 1) {
    if (drop.has(i)) continue
    content.push(i === first ? Object.freeze({ ...message.content[i], text: rewritten }) : message.content[i])
  }
  return Object.freeze({ ...message, content: Object.freeze(content) })
}

/**
 * True for a message the user typed by hand — not a subagent prompt, not a
 * command, not an assistant turn.
 * @param {object} message the pre-step message.
 * @returns {boolean} whether hand-typing owns it.
 */
function isTypedByUser(message) {
  if (!message || message.role !== 'user') return false
  const source = message.source
  return Boolean(source) && source.kind === 'user'
}

/* ─────────────────── release registry (button output must not be rewritten twice) ─────────────────── */

/** The composer button registers engine output here; pre-step skips a match once. */
const RELEASE_ROUTE = '/plugins/xqcfify/release'
const RELEASED_MAX = 8
const RELEASED_TTL_MS = 10 * 60 * 1000
const released = []

/** Whitespace-normalized match key (draft and message text may differ in spacing). */
const releaseKey = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()

function markReleased(text) {
  const key = releaseKey(text)
  if (key.length === 0) return
  const at = released.findIndex((item) => item.key === key)
  if (at >= 0) released.splice(at, 1)
  released.push({ key, at: Date.now() })
  while (released.length > RELEASED_MAX) released.shift()
}

/** Consume one registration; a hit removes it. @returns {boolean} was released. */
function consumeReleased(text) {
  const now = Date.now()
  while (released.length > 0 && now - released[0].at > RELEASED_TTL_MS) released.shift()
  const key = releaseKey(text)
  if (key.length === 0) return false
  const at = released.findIndex((item) => item.key === key)
  if (at < 0) return false
  released.splice(at, 1)
  return true
}

/* ─────────────────── release route plumbing ─────────────────── */

const MAX_BODY_BYTES = 256 * 1024

/** Read a JSON request body with native req/res (no dependencies). */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('error', reject)
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (raw.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch (error) {
        reject(new Error(`invalid JSON body: ${error.message}`))
      }
    })
  })
}

/** Accept only same-origin / directly-initiated write requests. */
function isTrustedWrite(req) {
  const site = String((req.headers && req.headers['sec-fetch-site']) || '').toLowerCase()
  if (site === 'cross-site') return false
  const method = String(req.method || 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD') return true
  const origin = String((req.headers && req.headers.origin) || '')
  if (origin.length === 0) return true
  try {
    const host = String((req.headers && req.headers.host) || '')
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/** PUT/POST { text } registers released output; GET is a liveness probe. */
const releaseHandler = async (req, res) => {
  const send = (code, payload) => {
    const body = JSON.stringify(payload)
    res.writeHead(code, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    })
    res.end(body)
  }
  try {
    if (!isTrustedWrite(req)) {
      send(403, { ok: false, error: 'cross-site request rejected' })
      return
    }
    const method = String(req.method || 'GET').toUpperCase()
    if (method === 'GET' || method === 'HEAD') {
      send(200, { ok: true, route: RELEASE_ROUTE, released: released.length })
      return
    }
    if (method !== 'PUT' && method !== 'POST') {
      send(405, { ok: false, error: `method not allowed: ${method}` })
      return
    }
    const body = await readJsonBody(req)
    const text = body && typeof body.text === 'string' ? body.text : ''
    if (text.trim().length === 0) {
      send(400, { ok: false, error: 'text required' })
      return
    }
    markReleased(text)
    send(200, { ok: true })
  } catch (error) {
    send(400, { ok: false, error: String((error && error.message) || error) })
  }
}

/* ─────────────────── apply ─────────────────── */

export function apply(ctx, config) {
  const maxLength = Number.isInteger(config?.maxLength) ? config.maxLength : 6000
  // Opt-in: dormant unless the user explicitly enables autoRewrite.
  const autoRewrite = typeof config?.autoRewrite === 'boolean' ? config.autoRewrite : false

  ctx.effect(() => ctx.tools.register({
    name: 'xqcfify',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: OUTPUT,
    async execute(args) {
      const text = typeof args?.text === 'string' ? args.text : ''
      const trimmed = text.trim()
      if (!trimmed) throw new Error('xqcfify: text is empty')
      if (trimmed.length > maxLength) {
        throw new Error(`xqcfify: text is too long (${trimmed.length} > ${maxLength} UTF-16 units)`)
      }
      return rewrite(trimmed)
    },
  }), 'xqcfify: tool')

  // Auto-rewrite on send: intercept hand-typed user messages at agent/pre-step.
  // Plain prose only, within maxLength; anything else passes through untouched.
  ctx.effect(() => ctx.on('agent/pre-step', async (_payload, next) => {
    const decision = await next()
    if (!decision || decision.kind !== 'enter') return decision
    if (!autoRewrite) return decision
    const out = []
    let mutated = false
    for (const message of Array.isArray(decision.messages) ? decision.messages : []) {
      if (!isTypedByUser(message)) {
        out.push(message)
        continue
      }
      const collected = collectText(message)
      if (collected === null) {
        out.push(message)
        continue
      }
      // The composer button already rewrote this draft: send it as it stands.
      if (consumeReleased(collected.text)) {
        out.push(message)
        continue
      }
      // Engine guidance limits: plain prose, no attachment placeholders, within maxLength.
      if (collected.text.includes('```') || collected.text.includes('\uFFFC') || collected.text.length > maxLength) {
        out.push(message)
        continue
      }
      let output
      try {
        output = rewrite(collected.text)
      } catch {
        // A broken message must never break the turn: pass it through untouched.
        out.push(message)
        continue
      }
      out.push(replaceText(message, collected, output))
      mutated = true
    }
    return mutated ? { ...decision, messages: out } : decision
  }), 'xqcfify: pre-step auto-rewrite')

  // Release route. webServer arrives late on cold start, so bare `ctx.webServer`
  // would throw; ctx.inject waits for the service instead (dsh-prompt-hardener
  // lesson). A duplicate exact route on HMR re-entry is not fatal: the old
  // handler still serves the same registry.
  ctx.effect(() => {
    const fiber = ctx.inject(['webServer'], (child) => {
      let disposer = null
      try {
        disposer = child.webServer.register({ kind: 'exact', path: RELEASE_ROUTE, handler: releaseHandler })
      } catch {
        return () => {}
      }
      return () => {
        try {
          disposer()
        } catch {
          /* already gone; teardown must not throw */
        }
      }
    })
    return () => {
      try {
        fiber.dispose()
      } catch {
        /* already gone */
      }
    }
  }, 'xqcfify: release route')
}