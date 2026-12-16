/**
 * One-off extraction helper: pulls every C# string literal out of the upstream
 * xQcify-for-Codex sources (verbatim @"..." and plain "...") so the JS port
 * references byte-identical corpus text instead of hand-transcribed strings.
 * Outputs: literals.js (FullRewrite.cs), scenes.js (Scenes.cs), voice.js (VoiceData.cs).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, '..', 'xQcify-for-Codex')

/** Extract all string literals from a C# source, keyed by "line:idx". */
function extractLiterals(text) {
  const lines = text.split('\n')
  const out = []
  lines.forEach((line, li) => {
    let idx = 0
    let i = 0
    while (i < line.length) {
      const c = line[i]
      if (c === '@' && line[i + 1] === '"') {
        i += 2
        let value = ''
        while (i < line.length) {
          if (line[i] === '"') {
            if (line[i + 1] === '"') { value += '"'; i += 2 } else break
          } else { value += line[i]; i++ }
        }
        i++
        out.push({ line: li + 1, idx, value })
        idx++
      } else if (c === '"') {
        i++
        let value = ''
        while (i < line.length) {
          if (line[i] === '\\') { value += line[i + 1]; i += 2 }
          else if (line[i] === '"') break
          else { value += line[i]; i++ }
        }
        i++
        out.push({ line: li + 1, idx, value })
        idx++
      } else i++
    }
  })
  return out
}

function emitModule(path, header, literals) {
  const body = literals.map(l => `  ${JSON.stringify(`${l.line}:${l.idx}`)}: ${JSON.stringify(l.value)},`).join('\n')
  writeFileSync(path, `${header}\nexport const lit = {\n${body}\n}\n`, 'utf8')
  console.log(`${path}: ${literals.length} literals`)
}

// FullRewrite.cs
const fr = readFileSync(join(src, 'FullRewrite.cs'), 'utf8')
const frLits = extractLiterals(fr)
emitModule(join(here, 'literals.js'),
  '/** Byte-identical corpus strings extracted from upstream FullRewrite.cs (MIT, wishlessable). Key = "sourceLine:literalIndex". */',
  frLits)

// Scenes.cs: each scene block is `new Scene(cue, reactions, callbacks)` over 3 lines.
const sc = readFileSync(join(src, 'Scenes.cs'), 'utf8')
const scLits = extractLiterals(sc)
const byLine = new Map()
for (const l of scLits) {
  if (!byLine.has(l.line)) byLine.set(l.line, [])
  byLine.get(l.line).push(l)
}
const sceneLines = [...byLine.keys()].filter(line => sc.split('\n')[line - 1].includes('new Scene('))
if (sceneLines.length !== 23) throw new Error(`expected 23 scenes, found ${sceneLines.length}`)
const sceneEntries = sceneLines.map(L => {
  const cue = byLine.get(L)[0].value
  const reactions = byLine.get(L + 1)[0].value
  const callbacks = byLine.get(L + 2)[0].value
  return `  { cue: ${JSON.stringify(cue)}, reactions: ${JSON.stringify(reactions)}, callbacks: ${JSON.stringify(callbacks)} },`
})
writeFileSync(join(here, 'scenes-data.js'),
  '/** Byte-identical scene corpus extracted from upstream Scenes.cs (MIT, wishlessable). reactions/callbacks are \'|-joined\'. */\n'
  + 'export const sceneDefs = [\n' + sceneEntries.join('\n') + '\n]\n', 'utf8')
console.log(`scenes-data.js: ${sceneEntries.length} scenes`)

// VoiceData.cs: only `calm` is used by the rewrite engine; keep the language fragments for fidelity.
const vd = readFileSync(join(src, 'VoiceData.cs'), 'utf8')
const vdLines = vd.split('\n')
const names = { 3: 'calm', 4: 'start', 5: 'hot', 6: 'ask', 7: 'finish', 8: 'bridge', 10: 'terms', 11: 'jokes' }
const voiceEntries = []
for (const [line, name] of Object.entries(names)) {
  const lits = extractLiterals(vdLines[line - 1])
  if (lits.length === 0) throw new Error(`VoiceData line ${line}: no literals`)
  voiceEntries.push(`  ${name}: ${JSON.stringify(lits.map(l => l.value))},`)
}
writeFileSync(join(here, 'voice-data.js'),
  '/** Language fragments extracted from upstream VoiceData.cs (MIT, wishlessable). */\n'
  + 'export const voice = {\n' + voiceEntries.join('\n') + '\n}\n', 'utf8')
console.log(`voice-data.js: ${Object.keys(names).length} groups`)