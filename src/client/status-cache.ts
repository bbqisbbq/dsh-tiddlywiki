/**
 * Shared `/dsh-tiddlywiki/status` reader (v0.19.5).
 *
 * WHY: four independent surfaces (center panel, rightbar/side frames, sync
 * button, quick-note config reader) each carried their own `fetchStatus()` — on
 * mount they all fired at once, and every call makes the HOST run up to five
 * `git` subprocesses (its own 2s cache only helps inside one request window).
 * One module with a short TTL plus IN-FLIGHT COALESCING means a burst of
 * consumers shares a single HTTP request, which also keeps the git probe count
 * predictable.
 *
 * The cache holds the PROMISE (not the value) so concurrent callers await the
 * same request; a rejection is never cached.
 *
 * @module dsh-tiddlywiki/client/status-cache
 */
import { setLang } from './i18n.ts'
import { STATUS_ENDPOINT } from './endpoints.ts'

/** The subset of the host status payload the client surfaces consume. */
export interface StatusPayload {
  ok?: boolean
  status: string
  /**
   * This knowledge base's OWN loopback origin (the TW child process, v0.36.8).
   * The desktop renderer (`dsh-app:`) frames THIS instead of the proxy — see
   * `resolveTwUrl`; http(s) pages keep using `twProxy`.
   */
  url?: string
  /** Same-origin TW proxy path (e.g. /dsh-tiddlywiki/tw/); the iframe base. */
  twProxy?: string
  wikiPath?: string
  error?: string
  git?: {
    exists?: boolean
    branch?: string
    dirty?: boolean
    dirtyFiles?: string[]
    remote?: string
    lastCommit?: string
    ahead?: number
    behind?: number
  }
  note?: { tag?: string }
  /**
   * The knowledge-base roster (v0.28.0). `mode` decides whether per-wiki paths
   * are used at all; `defaultId` is what the agent falls back to. Deliberately
   * WITHOUT per-wiki git status — that would spawn up to five git processes per
   * wiki on every poll.
   */
  /**
   * The configured UI language of the targeted wiki (v0.30.6), raw. `fetchStatus`
   * feeds it to `setLang()` so every client surface speaks it.
   */
  lang?: string
  mode?: string
  defaultId?: string
  wikis?: Array<{
    id: string
    label: string
    status: string
    agentVisible: boolean
    autostart: boolean
    running: boolean
    path: string
    /** Per-wiki direct TW origin (v0.36.8), present while that wiki runs. */
    url?: string
    /** Per-wiki entry icon (v0.28.4): a curated name or a short emoji. */
    icon?: string
  }>
  ui?: {
    showQuickNote?: boolean
    showQuickNoteDock?: boolean
    quickNoteMode?: 'native' | 'card'
    sidebarLabel?: string
    /** 入口行位置（v0.36.2）：top=新建会话下方；bottom=会话列表下方；hidden=不显示。 */
    sidebarEntryPosition?: 'top' | 'bottom' | 'hidden'
    showPanelStatus?: boolean
    showSyncButton?: boolean
    followDshTheme?: boolean
    darkPalette?: string
    tabLabel?: string
    showSessionTab?: boolean
    showRightbarTab?: boolean
  }
  logs?: string[]
}

/** TTL for the shared status cache (the host itself caches git status 2s). */
const STATUS_TTL_MS = 2_000

/**
 * How long a SYNCHRONOUS snapshot stays readable (v0.35.0).
 *
 * Longer than {@link STATUS_TTL_MS} on purpose: this is not a request cache but
 * a "what did we last learn" memo for callers that may not await (the session
 * context menu, whose resolver runs inside a 1 s host budget). 60 s is short
 * enough that a wiki added/removed in the settings page shows up quickly, and
 * long enough that a menu opened between polls never comes up empty.
 */
const SNAPSHOT_TTL_MS = 60_000

let cache: { at: number; value: Promise<StatusPayload | null> } | undefined

/**
 * Last successfully parsed payload, kept for {@link peekStatus}. `at` is the
 * moment THAT payload arrived, not the moment of the peek.
 */
let snapshot: { at: number; value: StatusPayload } | undefined

/**
 * Fetch `/status`, coalescing concurrent callers and reusing a response for
 * `STATUS_TTL_MS`. Resolves `null` on any transport/HTTP failure (callers keep
 * their existing "treat as offline" behaviour).
 */
export function fetchStatus(): Promise<StatusPayload | null> {
  if (cache !== undefined && Date.now() - cache.at < STATUS_TTL_MS) return cache.value
  const pending = (async (): Promise<StatusPayload | null> => {
    try {
      const res = await fetch(STATUS_ENDPOINT, { signal: AbortSignal.timeout(8_000) })
      if (!res.ok) return null
      const payload = (await res.json()) as StatusPayload
      // One place keeps the client's language in sync with the host's config
      // (v0.30.6): every surface already reads /status through this cache.
      // 只在 payload **真的带**语言时喂（v0.33.4）：旧宿主 / 错误态 / 未运行库的精简
      // payload 没有 `lang`，而这里每 2s 无条件调用一次 —— 一次缺字段就会把用户选的
      // `en` 永久打回 `zh`（`setLang()` 自身也拒绝空值，这里是第二道闸）。
      if (typeof payload.lang === 'string' && payload.lang.trim().length > 0) setLang(payload.lang)
      // A real answer is the only thing `peekStatus` may ever hand out.
      snapshot = { at: Date.now(), value: payload }
      return payload
    } catch {
      return null
    }
  })()
  cache = { at: Date.now(), value: pending }
  // Never keep a failed probe cached for the TTL: the next caller must retry.
  void pending.then((value) => { if (value === null && cache?.value === pending) cache = undefined })
  return pending
}

/** Drop the cached probe (settings saved / explicit refresh). */
export function invalidateStatus(): void {
  cache = undefined
  snapshot = undefined
}

/**
 * Read the most recent `/status` payload WITHOUT awaiting (v0.35.0).
 *
 * Returns `undefined` when nothing has been read yet, when the last read
 * failed, or when the snapshot is older than {@link SNAPSHOT_TTL_MS}. Callers
 * that need data but may not block (the session context menu) treat
 * `undefined` as "not now" and warm the cache for the next attempt with
 * `void fetchStatus()`; they never invent a payload.
 */
export function peekStatus(): StatusPayload | undefined {
  if (snapshot === undefined) return undefined
  if (Date.now() - snapshot.at > SNAPSHOT_TTL_MS) return undefined
  return snapshot.value
}
