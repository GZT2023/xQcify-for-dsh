/**
 * Local rule-based rewrite engine, ported from xQcify-for-Codex
 * (https://github.com/wishlessable/xQcify-for-Codex, MIT, wishlessable and contributors).
 *
 * The C# originals (FullRewrite.cs, Scenes.cs, VoiceData.cs) are the source of truth;
 * every corpus string and regex below is referenced byte-identically through the
 * extracted literal modules (literals.js, scenes-data.js, voice-data.js), keyed by
 * "sourceLine:literalIndex" of FullRewrite.cs. No network, no model calls.
 */
import { lit } from './literals.js'
import { sceneDefs } from './scenes-data.js'
import { voice } from './voice-data.js'

/** Fetch one extracted literal; throws loudly if a key goes missing. */
function L(line, idx = 0) {
  const value = lit[`${line}:${idx}`]
  if (value === undefined) throw new Error(`xqcfify engine: missing literal ${line}:${idx}`)
  return value
}

/** Compile a regex with the same options the C# source used. */
function R(pattern, flags) {
  return new RegExp(pattern, flags)
}

/** Escape a literal string for interpolation into a regex (Regex.Escape). */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Trim the exact character set the C# Trim(' ','：',':','。','.') used. */
function trimChars(text, chars) {
  let start = 0
  let end = text.length
  while (start < end && chars.includes(text[start])) start++
  while (end > start && chars.includes(text[end - 1])) end--
  return text.slice(start, end)
}

// 23 scene templates (Scenes.cs). Cues are case-insensitive, as in the C# source.
const scenes = sceneDefs.map(scene => ({
  cue: R(scene.cue, 'i'),
  reactions: scene.reactions.split('|'),
  callbacks: scene.callbacks.split('|'),
}))

// Process-global variation state, mirroring FullRewrite's statics:
// `recent` remembers the last outputs, `lastPhrases` the phrases used in the
// previous round, and `thisRound` the phrases used in the current round.
const recent = []
let lastPhrases = new Set()
let thisRound = new Set()

/** Pick a phrase not used in this round, avoiding the previous round's phrases when possible. */
function pick(...items) {
  const start = Math.floor(Math.random() * items.length)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < items.length; i++) {
      const phrase = items[(start + i) % items.length]
      if (pass === 0 && lastPhrases.has(phrase)) continue
      if (thisRound.has(phrase)) continue
      thisRound.add(phrase)
      return phrase
    }
  }
  return items[start]
}

const protectedSpans = R(L(24), 'g')
const condBefore = R(L(39), 'i')
const boundary = R(L(44), 'i')
const clauses = R(L(45), 'g')
const verb = R(L(46))
const quantity = R(L(47), 'i')
const splitWords = R(L(57))
const englishPrefix = R(L(58), 'i')
const feelPrefix = R(L(59))
const labelCheck = R(L(60))
const labelHitBad = R(L(62))
const wordCn = R(L(63, 0))
const wordEn = R(L(63, 1))
const limitBad = R(L(76))
const skipStart = R(L(79), 'i')
const numberBad = R(L(81))
const fallbackBad = R(L(82), 'i')
const sceneNeg = R(L(90))
const situationGuard = R(L(113))
const symptomRe = R(L(114))
const changeRe = R(L(119))
const endChangeRe = R(L(128))
const whyRe = R(L(135))
const bagRe = R(L(137, 0))
const animRe = R(L(139, 0))
const buttonRe = R(L(139, 1))
const slowRe = R(L(141))
const templateRe = R(L(143))
const explainRe = R(L(149))
const changeMainRe = R(L(159))
const punctBeforeRe = R(L(171, 0))
const nextStartRe = R(L(177, 0))
const endPunctRe = R(L(181, 0))
const reconnectSuffix = L(183, 0)
const limitApiA = R(L(186, 0))
const limitApiB = R(L(186, 1), 'i')
const limitRead = R(L(187, 0))
const controlChars = R(L(195), 'g')
const cjkRe = R(L(197, 0))
const latinRe = R(L(197, 1))

/**
 * Sentence cut points on the same-length mask (FullRewrite.Cuts).
 * Returns the indices just after each usable pause, respecting bracket depth,
 * minimum distances, and conditional clauses.
 */
function cuts(mask, cn) {
  const result = []
  const open = L(31)
  const close = L(32)
  const strongSet = L(34)
  const commaSet = L(35)
  const nextSet = L(37)
  let depth = 0
  let last = 0
  for (let i = 0; i < mask.length - 1; i++) {
    const c = mask[i]
    if (open.includes(c)) depth++
    if (close.includes(c) && depth > 0) depth--
    if (depth > 0) continue
    const strong = strongSet.includes(c) || (c === '.' && /\s/.test(mask[i + 1]))
    if (!strong && !commaSet.includes(c)) continue
    if (i - last < (cn ? 5 : 15) || mask.length - i < (cn ? 6 : 14)) continue
    if (nextSet.includes(mask[i + 1])) continue
    const before = mask.slice(last, i)
    if (!strong && condBefore.test(before)) continue
    result.push(i + 1)
    last = i + 1
  }
  return result
}

/** Derive a short spoken label for one clause (FullRewrite.Label). */
function label(clause, hit, cn) {
  let part = trimChars(clause, ' ：:。.')
  if (cn) {
    part = part.replace(verb, '')
    part = part.split(splitWords)[0]
  } else {
    part = part.replace(englishPrefix, '')
  }
  part = part.replace(feelPrefix, '')
  if (labelCheck.test(part)) part = ''
  if (part.length >= 2 && part.length <= (cn ? 16 : 32) && !part.includes('__')
    && (hit == null || part.includes(hit[0]))) return part
  if (hit != null && !labelHitBad.test(hit[0])) return hit[0]
  const word = part.match(cn ? wordCn : wordEn)
  return word ? word[0] : (cn ? L(64, 0) : L(64, 1))
}

/**
 * Analyze the mask into topics, plus the extracted restriction and number
 * (FullRewrite.Analyze). Scenes are matched only for Chinese input, at most 4.
 */
function analyze(mask, cn) {
  const list = []
  let limit = null
  let number = null
  const seen = new Set()
  let fallback = null
  let skip = false
  for (const m of mask.matchAll(clauses)) {
    const c = m[0].trim()
    if (c.length === 0) continue
    if (boundary.test(c)) {
      if (limit == null && !limitBad.test(c) && c.length <= 32) limit = c.replace(/\.+$/, '')
      skip = true
      continue
    }
    if (skip && skipStart.test(c)) continue
    skip = false
    if (number == null && quantity.test(c) && !numberBad.test(c)) number = quantity.exec(c)[0]
    if (fallback == null && c.length > 1 && !fallbackBad.test(c)) {
      fallback = { offset: m.index, label: label(c, null, cn), phrase: c }
    }
    if (!cn || list.length >= 4) continue
    let best = null
    let chosen = null
    for (const sc of scenes) {
      const h = sc.cue.exec(c)
      if (!h) continue
      if (seen.has(sc)) break
      if (sceneNeg.test(c.slice(0, h.index))) continue
      best = h
      chosen = sc
      break
    }
    if (best == null) continue
    list.push({ offset: m.index + best.index, label: label(c, best, true), phrase: c, scene: chosen })
    seen.add(chosen)
  }
  if (list.length === 0) list.push(fallback ?? { offset: 0, label: cn ? L(97, 0) : L(97, 1), phrase: '' })
  return { list, limit, number }
}

/** English reactions (FullRewrite.English). */
function english(d, end) {
  const s = d.phrase
  const who = d.label
  if (R(L(102), 'i').test(s)) return end ? L(103, 0) : L(103, 1)
  if (R(L(104), 'i').test(s)) return end ? L(105, 0) : L(105, 1)
  if (R(L(106), 'i').test(s)) return end ? L(107, 0) : L(107, 1)
  return end
    ? pick(L(108, 0), L(108, 1))
    : pick(L(109, 0) + who + L(109, 1), L(109, 2) + who + L(109, 3))
}

/** Recombine trigger/symptom or before/after change when the clause supplies both (FullRewrite.Situation). */
function situation(clause) {
  if (situationGuard.test(clause)) return null
  const symptom = symptomRe.exec(clause)
  if (symptom) {
    const cause = symptom[1]
    const effect = symptom[2]
    return pick(
      L(117, 0) + cause + L(117, 1) + effect + L(117, 2),
      L(117, 3) + cause + L(117, 4) + effect + L(117, 5),
      L(117, 6) + cause + L(117, 7) + effect + L(117, 8),
    )
  }
  const change = changeRe.exec(clause)
  if (change) {
    const a = change[1]
    const b = change[3]
    return pick(
      L(122, 0) + a + L(122, 1) + b + L(122, 2),
      L(122, 3) + a + L(122, 4) + b + L(122, 5),
    )
  }
  return null
}

/** One spoken reaction for one topic (FullRewrite.Reaction). */
function reaction(d, cn, end) {
  if (!cn) return english(d, end)
  if (end && d.scene == null && endChangeRe.test(d.phrase)) {
    return pick(L(128, 1), L(128, 2), L(128, 3))
  }
  if (!end) {
    const specific = situation(d.phrase)
    if (specific != null && (d.scene == null || Math.random() < 0.25)) return specific
  }
  if (d.phrase.length === 0) return pick(L(130, 0), L(130, 1))
  if (d.scene != null) {
    const line = pick(...(end ? d.scene.callbacks : d.scene.reactions)).replaceAll('$', () => d.label)
    if (end) return line
    if (whyRe.test(d.phrase) && Math.random() < 0.5) {
      return pick(L(136, 0), L(136, 1), L(136, 2)) + line
    }
    if (bagRe.test(d.phrase) && d.phrase.includes(L(137, 1))) {
      return pick(L(138, 0), L(138, 1))
    }
    if (animRe.test(d.phrase) && buttonRe.test(d.phrase)) {
      return pick(line, L(140, 0))
    }
    if (slowRe.test(d.phrase) && Math.random() < 0.5) {
      return pick(L(142, 0), line)
    }
    if (templateRe.test(d.phrase) && Math.random() < 0.5) {
      return pick(L(144, 0), L(144, 1))
    }
    return line
  }
  const w = d.label
  if (end) {
    return pick(
      L(148, 0) + w + L(148, 1),
      L(148, 2) + w + L(148, 3),
      L(148, 4) + w + L(148, 5),
    )
  }
  if (explainRe.test(d.phrase)) {
    return pick(L(150, 0) + w + L(150, 1), L(150, 2) + w + L(150, 3))
  }
  return pick(
    L(151, 0) + w + L(151, 1),
    L(151, 2) + w + L(151, 3),
    L(151, 4) + w + L(151, 5),
  )
}

/** Full spoken rendering of one input (FullRewrite.Render). */
function render(input, mask, cn, cutList) {
  const { list: topics, limit, number } = analyze(mask, cn)
  const main = topics[0]
  const parts = []
  const call = pick(...voice.calm)
  if (cn && changeMainRe.test(main.phrase)) {
    parts.push(pick(L(159, 1), L(159, 2), L(159, 3), L(159, 4)))
  } else if (cn && main.phrase.length === 0) {
    parts.push(pick(L(160, 0), L(160, 1), L(160, 2), L(160, 3)))
  } else if (cn) {
    parts.push(pick(
      call + L(161, 0) + main.label + L(161, 1),
      L(161, 2) + main.label + L(161, 3),
      L(161, 4),
      L(161, 5),
      L(161, 6) + main.label + L(161, 7),
      L(161, 8),
    ))
  } else {
    parts.push(pick(call + L(162, 0), L(162, 1), L(162, 2), L(162, 3), L(162, 4)))
  }
  let pos = 0
  for (let i = 0; i < topics.length; i++) {
    const d = topics[i]
    let cut = cutList.find(x => x > d.offset && x > pos) ?? 0
    if (i + 1 < topics.length && cut > topics[i + 1].offset) cut = 0
    if (cut <= 0 || d.scene == null || !cn) cut = input.length
    parts.push(input.slice(pos, cut))
    pos = cut
    if (cut > 0 && !punctBeforeRe.test(input[cut - 1])) parts.push(cn ? L(171, 1) : L(171, 2))
    if (!cn) parts.push(L(172))
    parts.push(reaction(d, cn, false))
    if (pos === input.length) break
    const next = mask.slice(pos, pos + Math.min(60, mask.length - pos))
    if (boundary.test(next)) parts.push(pick(L(176, 0), L(176, 1), L(176, 2), L(176, 3)))
    else if (!nextStartRe.test(next)) parts.push(pick(L(177, 1), L(177, 2), L(177, 3), L(177, 4)))
  }
  if (pos < input.length) {
    parts.push(input.slice(pos))
    if (!endPunctRe.test(input)) parts.push(L(181, 1))
  }
  if (number != null && cn && R(escapeRegExp(number) + reconnectSuffix).test(mask) && number.includes(L(183, 1))) {
    parts.push(pick(L(184, 0) + number + L(184, 1), L(184, 2) + number + L(184, 3)))
  } else if (number != null && cn) {
    parts.push(pick(L(185, 0) + number + L(185, 1), L(185, 2) + number + L(185, 3)))
  }
  if (cn && limit != null && limitApiA.test(limit) && limitApiB.test(limit)) {
    parts.push(pick(L(186, 2), L(186, 3) + limit + L(186, 4)))
  } else if (cn && limit != null && limitRead.test(limit)) {
    parts.push(pick(L(187, 1) + limit + L(187, 2), L(187, 3) + limit + L(187, 4)))
  } else if (cn && limit != null) {
    parts.push(pick(
      L(188, 0) + limit + L(188, 1),
      L(188, 2) + limit + L(188, 3),
      L(188, 4) + limit + L(188, 5),
    ))
  } else if (cn) {
    parts.push(reaction(main, true, true))
  } else {
    parts.push(L(190) + reaction(main, false, true))
  }
  parts.push(cn
    ? pick(L(191, 0), L(191, 1), L(191, 2), L(191, 3), L(191, 4))
    : pick(L(191, 5), L(191, 6), L(191, 7), L(191, 8), L(191, 9)))
  return parts.join('')
}

/**
 * Rewrite one plain-text requirement (FullRewrite.Run). Retries up to 12 times
 * to avoid repeating the recent outputs, then updates the variation memory.
 */
export function rewrite(raw) {
  const input = raw.trim().replace(controlChars, L(195, 1))
  const mask = input.replace(protectedSpans, m => '_'.repeat(m.length))
  const cn = cjkRe.test(mask) || (!latinRe.test(mask) && cjkRe.test(input))
  const cutList = cuts(mask, cn)
  let output
  let tries = 0
  do {
    thisRound = new Set()
    output = render(input, mask, cn, cutList)
  } while (recent.includes(output) && ++tries < 12)
  lastPhrases = new Set(thisRound)
  recent.push(output)
  if (recent.length > 6) recent.shift()
  return output
}