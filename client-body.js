/**
 * Client UI half of the xqcfify bundle: a ⚡ pill docked at the left of the
 * composer tool row (`conversation.input.left`, the seat dsh-prompt-hardener
 * uses), which autonomously decides whether the current draft can be rewritten,
 * rewrites it locally with the inlined engine, and replaces the draft.
 * Sending stays with the user — exactly like the upstream overlay button.
 *
 * After a rewrite the pill registers the output on the host's release route, so
 * `agent/pre-step` auto-rewrite sends it as it stands instead of rewriting it
 * a second time (pattern from dsh-prompt-hardener, MIT).
 *
 * This file is concatenated into client.js by build-client.mjs and runs
 * inside the module factory, where `React`, `h`, and the engine's `rewrite`
 * are already in scope. Plain JavaScript only: no imports, no JSX.
 */

const { useState, useRef, useEffect } = React;

/** Locale namespace for this plugin's client copy. */
const NS = '@local/xqcfify';

/** Host release route: engine output registered here is not rewritten twice. */
const RELEASE_ROUTE = '/plugins/xqcfify/release';

/**
 * UI copy, routed through the Client locale service (zh base + en).
 * The tool row is narrow, so the transient hints are SHORT — they swap the
 * pill label for 3s; the full guidance lives in the tooltip.
 */
const DICTS = {
  zh: {
    'button.label': 'xQcify',
    'button.tooltip': '点击改写输入框草稿，再点一次从原稿换一版；发不发由你决定。消息默认原样发送（在配置里开启 autoRewrite 后，发送时才会自动改写）',
    'hint.done': '✓ 改好了',
    'hint.empty': '先输入需求',
    'hint.plain': '要纯文本',
    'hint.busy': '忙着呢',
    'hint.failed': '失败了',
  },
  en: {
    'button.label': 'xQcify',
    'button.tooltip': 'Rewrite the composer draft; click again for another version from the original. Sending is up to you. Messages send as typed by default (enable autoRewrite in config to rewrite on send)',
    'hint.done': '✓ Rewritten',
    'hint.empty': 'Type first',
    'hint.plain': 'Plain text',
    'hint.busy': 'Busy',
    'hint.failed': 'Failed',
  },
};

/** Same guidance limit the host tool and pre-step use by default. */
const MAX_LEN = 6000;

/** Component-local styles; rendered as a React element so unmounting removes them. */
const CSS = [
  '.xqcfify-anchor { display: inline-flex; align-items: center; min-width: 0; }',
  '.xqcfify-pill {',
  '  display: inline-flex; align-items: center; gap: 5px;',
  '  padding: 3px 10px; border-radius: 999px;',
  '  border: 1px solid var(--dsw-alias-border-l1);',
  '  background: var(--dsw-alias-bg-layer-1);',
  '  color: var(--dsw-alias-label-primary);',
  '  font-size: 12px; line-height: 1.4; cursor: pointer; font-family: inherit;',
  '  white-space: nowrap;',
  '}',
  '.xqcfify-pill:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }',
  '.xqcfify-pill:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
  '.xqcfify-bolt { flex: none; display: block; }',
].join('\n');

/** The bundle's lightning artwork, scaled into the pill. */
function Bolt() {
  return h('svg', {
    className: 'xqcfify-bolt',
    viewBox: '0 0 64 64',
    width: 14,
    height: 14,
    'aria-hidden': true,
  }, h('path', {
    d: 'M37 6 L13 37 L28 37 L24 58 L51 24 L35 24 Z',
    fill: '#ffda45',
    stroke: '#11121a',
    'stroke-width': 2,
    'stroke-linejoin': 'round',
  }));
}

/**
 * The dock entry. Props come from the input-left slot: `useInput` reads the
 * draft state, `inputActions` writes it back, `t` is the locale seat.
 */
function XqcfifyButton({ useInput, inputActions, t }) {
  const state = useInput((s) => s);
  const [hint, setHint] = useState(null);
  /** Upstream App.cs keeps `original`/`previous` in process memory; here in refs. */
  const originalRef = useRef(null);
  const previousRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
  }, []);

  /** Transient status: swaps the pill label for 3s, like the upstream Flash(). */
  function flash(text) {
    setHint(text);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHint(null);
    }, 3000);
  }

  /**
   * Autonomous decision, mirroring upstream App.cs Rewrite():
   * busy phase → wait; empty draft → ask for input; code block / object
   * replacement char / over-length → ask for plain text; otherwise rewrite
   * and replace the draft. A second click while the draft still equals the
   * last output regenerates from the stored original (换一版).
   */
  function onClick() {
    if (state.phase !== 'plain') {
      flash(t('hint.busy'));
      return;
    }
    const raw = state.draft;
    const body = raw.trim();
    const repeat = body !== '' && body === previousRef.current;
    const source = repeat ? originalRef.current : body;
    if (!source) {
      flash(t('hint.empty'));
      return;
    }
    if (source.length > MAX_LEN || raw.includes('```') || raw.includes('\uFFFC')) {
      flash(t('hint.plain'));
      return;
    }
    let output;
    try {
      output = rewrite(source);
    } catch (err) {
      flash(t('hint.failed'));
      return;
    }
    inputActions.setDraft(output);
    originalRef.current = source;
    previousRef.current = output;
    // Tell the host this draft is engine output, so agent/pre-step sends it
    // as it stands instead of rewriting it a second time. Fire-and-forget:
    // if the registration is lost, pre-step merely rewrites once more.
    try {
      fetch(RELEASE_ROUTE, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: output }),
      }).catch(() => {});
    } catch {
      /* no fetch available: harmless, pre-step may rewrite once more */
    }
    flash(t('hint.done'));
  }

  return h('span', { className: 'xqcfify-anchor', 'data-xqcfify': 'dock' },
    h('style', null, CSS),
    h('button', {
      type: 'button',
      className: 'xqcfify-pill',
      onClick,
      title: t('button.tooltip'),
      'aria-label': t('button.tooltip'),
    },
      h(Bolt),
      h('span', null, hint !== null ? hint : t('button.label')),
    ),
  );
}

function apply(ctx) {
  // HMR re-runs apply without unmounting the old instance first (a real-machine
  // record from dsh-prompt-hardener): tear the previous copy down so slot
  // entries do not double-register.
  try {
    if (typeof window.__XQCFIFY_DISPOSE__ === 'function') window.__XQCFIFY_DISPOSE__();
  } catch {
    /* the old instance was already broken; the new one still mounts */
  }
  const disposers = [];
  const own = (fn, label) => {
    const dispose = ctx.effect(fn, label);
    disposers.push(typeof dispose === 'function' ? dispose : () => {});
  };
  window.__XQCFIFY_DISPOSE__ = () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
        /* one bad disposer must not block the rest */
      }
    }
  };

  const locale = ctx.get('locale');
  // Dictionaries MUST be registered inside an effect: register() hands back a
  // disposer, and an untracked one leaks — the locale service outlives this
  // plugin's fiber, so teardown never clears it, and a re-import then hits
  // "locale namespace already has locale" (register throws on duplicates).
  own(() => {
    if (locale === undefined) return undefined;
    const dictDisposers = [];
    for (const id of Object.keys(DICTS)) {
      try {
        dictDisposers.push(locale.register(NS, id, DICTS[id]));
      } catch {
        // Already registered (leaked by an untracked predecessor instance):
        // the existing copy serves the same keys; keep going instead of dying.
      }
    }
    return () => {
      for (const dispose of dictDisposers) {
        try {
          dispose();
        } catch {
          /* one bad disposer must not block the rest */
        }
      }
    };
  }, 'xqcfify: dictionaries');
  let boundT = (key) => key;
  if (locale !== undefined && typeof locale.bind === 'function') {
    try {
      boundT = locale.bind(NS);
    } catch {
      /* keep the identity fallback */
    }
  }

  own(() => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: 'xqcfify',
    order: 30,
    locale: NS,
    label: () => boundT('button.label'),
  }, XqcfifyButton)), 'xqcfify: composer control');
}

return { inject: ['slots', 'locale'], apply };