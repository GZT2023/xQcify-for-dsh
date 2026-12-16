# xQcify for DSH

Native DeepSeek Harness plugin ported from [xQcify-for-Codex](https://github.com/wishlessable/xQcify-for-Codex)
(MIT, © 2026 wishlessable and contributors).

The original is a Windows desktop overlay for Codex: a floating ⚡ button plus a
Ctrl+Shift+X hotkey that expands a plain requirement into a long, rambling
xQc-style stream-of-consciousness monologue, entirely offline. This port keeps
the whole local rule engine and exposes it the native DSH way three times: as
an agent tool, as a ⚡ xQcify pill in the composer's left control row, and as
an automatic rewrite applied to every plain-text message you send (the
`agent/pre-step` interception, architecture borrowed from
[dsh-prompt-hardener](https://github.com/ffyfox/dsh-prompt-hardener), MIT).
No overlay, no UI Automation, no network, no model calls.

## What it does

Call the `xqcfify` tool with plain text, get back the expanded monologue:

> 输入：帮我优化首页加载速度
> 输出（示意）：Okay，咱就说「首页加载速度」这块啊，帮我优化首页加载速度。我点一下，
> 等，等，等，开始怀疑刚才是不是没点上。…… Lock in.

The rewrite preserves the original text verbatim (it is woven into the output,
not replaced), and protects quoted literals, file paths, URLs, numbers, and
restriction clauses (「不要改动现有接口」 and friends get their own callback).
Repeated calls with the same input produce different variants; the last six
outputs are remembered to avoid immediate repetition.

## Port notes

- `engine.js` is a function-by-function port of `FullRewrite.cs`
  (`Pick`/`Cuts`/`Label`/`Analyze`/`English`/`Situation`/`Reaction`/`Render`/`Run`).
- `scenes-data.js` (23 scene templates), `voice-data.js`, and `literals.js`
  hold the corpus strings, extracted byte-identically from the upstream C#
  sources by `extract.mjs` (keyed by `sourceLine:literalIndex`), so no corpus
  text was hand-transcribed.
- `test-engine.mjs` ports the upstream `Tests.cs` assertions: input kept as a
  subsequence, parentheses untouched, no control characters, protected spans
  intact, output length, ≥10 distinct variants per input, and the special
  duration / API-guard / voice-input / change-value cases. All pass.
- The composer button ports `App.cs`'s `Rewrite()` decision logic (see below);
  not ported (desktop-only concerns): hotkeys, `Follow.cs` (window following),
  tray, Unicode keyboard write-back (DSH writes the draft through `setDraft`).

## Tool

- Name: `xqcfify`
- Parameter: `text` (string, required) — plain prose, ≤ `maxLength` UTF-16 units.
- Config: `maxLength` (integer, 100–20000, default 6000 — the upstream guidance
  limit) and `autoRewrite` (boolean, default `false` — **opt-in**; when `true`,
  intercept `agent/pre-step` and rewrite user messages on send). Both are set in
  `cordis.patch.yml` under the plugin row's `config`. The schema is
  hand-written standard-schema (not `@deepseek-ai/schemastery`), because the
  bundle is linked from this workspace and bare specifiers resolve from the real
  path, where harness packages are not installed. Note: cordis treats any
  truthy `issues` as a failure, so a valid result must omit `issues` entirely.

## Composer pill (Web UI)

The client half (`client.js`, generated) injects a ⚡ xQcify pill into the
`conversation.input.left` slot (the compact control row at the left of the
composer tool row, order 30) — the same widget position dsh-prompt-hardener
uses. It mirrors the upstream overlay button:

- Click: reads the draft via `useInput`, then autonomously decides —
  busy phase → wait hint; empty draft → 「先输入需求」; code block /
  attachment placeholder / over `maxLength` chars → 「请用纯文本」; otherwise
  rewrite with the inlined engine and replace the draft via
  `inputActions.setDraft`. That row is narrow, so the 3-second status hint
  temporarily replaces the pill label (「✓ 改好了」 and friends) instead of
  sitting beside it.
- Click again while the draft still equals the last output: regenerates from
  the stored original (「再点换一版」), like upstream's `previous`/`original`.
- **Never sends**: whether to submit stays with the user, exactly as asked.
- After a successful rewrite the pill fire-and-forgets the new draft text to
  the host's release route (`PUT /plugins/xqcfify/release`), so the
  auto-rewrite interceptor below lets that exact text through instead of
  rewriting it a second time on send.

The engine is inlined into `client.js` by `build-client.mjs` (the static client
module may only `require('react')`, and `harness.handle`/`host.call` belong to
the dynamic-plugin model, not to regular bundles). Edit the engine sources
(`client-body.js`), then re-run `node build-client.mjs`; never hand-edit
`client.js`. `test-client.mjs` exercises the button's decision paths against a
mocked module environment. UI copy goes through the Client locale service
(zh + en dictionaries registered under `@local/xqcfify` inside a tracked
`ctx.effect` — an untracked `register` leaks on teardown and a re-import then
throws "locale namespace already has locale", which once killed the whole
apply). The apply also guards HMR re-entry via `window.__XQCFIFY_DISPOSE__`:
the previous instance is torn down before a new one registers.

## Auto-rewrite on send (opt-in)

**Off by default.** Messages send exactly as you typed them; the ⚡ pill is the
only thing that rewrites, and only when you click it. To turn on hardener-style
auto-rewrite, set `autoRewrite: true` in the plugin row's `config`.

When enabled, the host intercepts `agent/pre-step` waterfalls: every user-typed
message (`role === 'user'`, `source.kind === 'user'`) whose text is plain prose —
no code fence, no attachment placeholder, within `maxLength` — is rewritten in
place before the model sees it, using the same local rule engine.
Assistant/subagent messages and non-`enter` decisions pass through untouched;
any engine error passes the message through unchanged. Texts that the composer
pill already rewrote (released via the route below, whitespace-normalized match,
10-minute TTL, 8-entry cap) are consumed once and skipped, so a button output is
never double-rewritten.

The release route is registered through `ctx.inject(['webServer'])` at
`/plugins/xqcfify/release`: `GET` is a liveness probe, `PUT`/`POST` with a
JSON `{text}` body records a release. Writes are guarded against cross-site
requests (`sec-fetch-site`) and foreign origins; a duplicate registration on
HMR re-entry is tolerated idempotently. (With `autoRewrite` off, the pill still
records releases but nothing consumes them — they simply expire; harmless.)

## Privacy & where your text lives

- The plugin makes **zero network calls** beyond one same-origin route
  (`/plugins/xqcfify/release`, a relative URL on the local DSH web server), and
  **never calls any model** — every rewrite is local string processing.
- Your text lives only in memory, never on disk:
  - the composer draft (browser) until you send it;
  - the release registry (host RAM): whitespace-normalized copies of
    button-rewritten drafts, capped at 8 entries with a 10-minute TTL, each
    consumed once;
  - the button's `original`/`previous` (client component refs) and the
    engine's variant memory (last six outputs) — RAM only.
- The runtime plugin writes no files and logs nothing (no logger calls, so
  message content is never recorded). The only file writes are dev tools
  (`extract.mjs`, `build-client.mjs`), which run at build time only.
- The release route rejects cross-site writes (`sec-fetch-site`) and foreign
  origins; `GET` is a liveness probe.
- On send, the rewritten text travels through the harness's normal agent
  pipeline — model routing is the harness's configuration, not something this
  plugin controls or observes.

## Install

Installed as a local bundle (`@local/xqcfify`) into the DSH profile; the patch
inserts the `xqcfify` plugin row. Remove it with the plugin manager, or
`plugin_manager` `remove_bundle`.

## License

MIT — see `LICENSE`. This is an independent, unofficial community port; no
endorsement by xQc or OpenAI.