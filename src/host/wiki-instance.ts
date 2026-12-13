/**
 * One knowledge base's runtime (v0.28.0) — the "wiki farm" replaces the single
 * `WikiServer` + client + config + committer quartet that used to live as loose
 * closure variables inside `apply()`.
 *
 * WHAT IS PER-WIKI, AND WHAT IS NOT
 * ---------------------------------
 * Per instance (everything that holds a folder or a port):
 *
 *   - `WikiServer`      one TW child process, one loopback port;
 *   - `TiddlyWebClient` the REST client for THAT port;
 *   - `ConfigStore`     the wiki's own `$:/plugins/dsh-tiddlywiki/config`
 *                       overlay (which is why per-wiki config already worked
 *                       before this refactor — it just was not addressable);
 *   - fs watcher for its own folder (the AUTO-COMMITTER is per REPOSITORY — see
 *     host/repo-committers.ts — because several wikis may share one repository
 *     and only one `git add -A` per repository may run);
 *
 * Shared by the whole plugin, therefore NOT here:
 *
 *   - `GitFace`  — every method takes the directory as an argument, so it is
 *                  stateless; M2 keys the COMMITTER by repository, not by wiki;
 *   - the clip bridge (one listener on one port);
 *   - the registered agent tools, routes and the prompt section (singletons by
 *     construction: the host rejects a duplicate tool/route/section name).
 *
 * LIFECYCLE CONTRACT
 * ------------------
 *   start()   server.start → load config tiddler → bootstrap seeds → git → arm extras
 *   restart() drain the syncer queue, THEN restart (ironclad rule #1)
 *   stop()    drain, then stop, then release the extras
 *   dispose() flush a pending commit, release extras, stop the child
 *
 * A failed `start()` must not leave a half-wired instance behind: the caller
 * decides whether to roll back, and `dispose()` is idempotent.
 *
 * @module dsh-tiddlywiki/host/wiki-instance
 */
import { watch, type FSWatcher } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type GitFace } from './git.ts'
import { ConfigStore, DARK_PALETTE_DEFAULT, type PluginConfigShape } from './config.ts'
import { TiddlyWebClient } from './tw-api.ts'
import { ensureLanguage, ensurePlugin, pinLanguageTiddler } from './admin.ts'
import { drainThenStop, flushPendingWrites, needsRestartAfterSeeds, runAllSeeds, waitForFileWrite } from './seeds.ts'
import { SHUTDOWN_DRAIN_BUDGET_MS } from './shutdown-budget.ts'
import { RENDER_PLUGIN_FILE } from './seed-render.ts'
import { WikiServer, TW_PROXY_PATH } from './wiki.ts'
import { entryPath, type WikiEntry } from './wiki-registry.ts'
import { tiddlywikiToolSummary } from './tools.ts'
import type { UiDefaultsPublic } from './routes.ts'
import type { BridgeConfig } from './clip-bridge.ts'

/**
 * Official plugin whose parser every note this plugin writes depends on
 * (`text/markdown`). `--init server` does NOT include it — see ensurePlugin().
 */
export const MARKDOWN_PLUGIN = 'tiddlywiki/markdown'

/**
 * The cordis `config:` block values one instance needs as its BASE layer (the
 * wiki's own config tiddler overlays them). Mirrors `ResolvedConfig` in
 * src/index.ts minus the per-instance location fields.
 */
export interface WikiInstanceBase {
  git: { autoCommit: boolean; debounceMs: number; remote: string; branch: string }
  note: { tag: string; workspaceMark: boolean }
  bridge: { enabled: boolean; port: number; token: string; tag: string; wiki?: string }
  prompt?: { enabled?: boolean; mode?: 'slim' | 'full'; extra?: string; override?: string }
  startup: { readyTimeoutMs: number }
  ui: {
    showQuickNote: boolean
    showQuickNoteDock: boolean
    quickNoteMode: 'native' | 'card'
    sidebarLabel: string
    /** 入口行位置（v0.36.2，`PluginConfigShape['ui']` 是宽松字符串，读时归一）。 */
    sidebarEntryPosition?: 'top' | 'bottom' | 'hidden'
    showPanelStatus: boolean
    showSyncButton: boolean
    followDshTheme: boolean
    darkPalette: string
    tabLabel: string
    showSessionTab: boolean
    showRightbarTab: boolean
    sendToAgent: { enabled: boolean; endpoint?: string; token?: string }
    allArticles: { pageSize: number }
  }
  uiLanguage: string
  auth: { username?: string; password?: string }
}

export interface WikiInstanceOptions {
  /** The registry entry this instance serves (kept in sync via {@link updateEntry}). */
  entry: WikiEntry
  /** cordis config block = the base layer for this wiki's effective config. */
  base: WikiInstanceBase
  /** Shared, stateless git face. */
  git: GitFace
  /** Resolve the installed tiddlywiki package root (plugin / language management). */
  twRoot: () => string
  /**
   * Debounced auto-commit for the folder this wiki lives in (v0.28.0).
   *
   * It goes through host/repo-committers.ts, NOT through a committer owned here:
   * several wikis may share one repository, and only ONE `git add -A` per
   * repository may run. Fire-and-forget by design (the fs watcher calls it).
   */
  touchCommit?: (dir: string) => void
  /** Flush that repository's pending commit (teardown / explicit sync). */
  flushCommits?: (dir: string) => Promise<void> | void
  /**
   * The same-origin proxy base this wiki's TW frontend must use (v0.28.0).
   *
   * The host wires it from the current mode: single mode keeps the legacy bare
   * path (so every existing install sees no diff), multi mode gives each wiki
   * `/dsh-tiddlywiki/tw/<id>/`. Without it, a wiki's embedded editor would build
   * its API URLs for the LEGACY path and be proxied to whichever wiki is default
   * — one wiki's UI over another wiki's data.
   *
   * Both forms route to the same child, so a stale value left over from a mode
   * flip is harmless.
   */
  proxyBase?: () => string
  /** Log sink (defaults to console.warn with the plugin prefix). */
  log?: (message: string) => void
}

/**
 * Ensure the wiki's `.gitignore` covers TW's transient artifacts, WITHOUT
 * clobbering rules the user added. Only touched when one of the managed lines
 * is missing; the user's own content is preserved verbatim.
 */
const MANAGED_GITIGNORE_LINES = [
  'tiddlers/$__temp_*',
  'tiddlers/$__StoryList*',
  'tiddlers/$__HistoryList*',
  '*.meta.tmp',
  // flush 哨兵（每次「重启前排干 syncer」都会重写，内容是时间戳）：不进 git，
  // 否则每次同步/播种都会给用户仓库塞一个无意义的 diff（v0.19.1）。
  'tiddlers/$__plugins_dsh-tiddlywiki_flush-probe.tid',
  'tiddlers/$__plugins_dsh-tiddlywiki_flush-probe.txt',
  'tiddlers/$__plugins_dsh-tiddlywiki_flush-probe.txt.meta',
]

async function writeGitignore(wikiPath: string): Promise<void> {
  const file = join(wikiPath, '.gitignore')
  let current = ''
  try {
    current = await readFile(file, 'utf8')
  } catch {
    /* absent → first run, write the default block */
  }
  const existing = current.split(/\r?\n/).map((line) => line.trim())
  const missing = MANAGED_GITIGNORE_LINES.filter((line) => !existing.includes(line))
  if (missing.length === 0) return
  const block = [
    '# TiddlyWiki transient artifacts (auto-managed by dsh-tiddlywiki)',
    ...missing,
    '',
  ].join('\n')
  const prefix = current.length === 0 ? '' : current.endsWith('\n') ? `${current}\n` : `${current}\n\n`
  await writeFile(file, `${prefix}${block}`, 'utf8')
}

/**
 * Watch one wiki's folders and touch the auto-committer on changes.
 *
 * ALWAYS attach an 'error' listener: `fs.watch` reports failures (Windows EPERM,
 * Linux ENOSPC when the inotify watch limit is exhausted) as an ASYNC 'error'
 * event, which a surrounding try/catch cannot catch. Node rethrows an unhandled
 * 'error' as an uncaught exception, and the host installs no handler → the whole
 * `dsh web` process dies. Degrading to "no watcher" is safe: our own writes still
 * call `touch()`.
 *
 * ⚠️ With N wikis there are N watchers. On Linux the inotify watch limit is a
 * real ceiling; the degradation above is what keeps that survivable.
 */
function watchWiki(wikiPath: string, onChange: () => void): () => void {
  const watchers: FSWatcher[] = []
  for (const dir of [join(wikiPath, 'tiddlers'), wikiPath]) {
    try {
      const watcher = watch(dir, { persistent: false }, () => onChange())
      watcher.on('error', (err) => {
        console.warn('[dsh-tiddlywiki] wiki watcher error (auto-commit still runs on our own writes):', err.message)
      })
      watchers.push(watcher)
    } catch {
      /* directory may not exist yet; the committer also fires on our own writes */
    }
  }
  return () => {
    for (const watcher of watchers) {
      try { watcher.close() } catch { /* already closed */ }
    }
  }
}

/** One knowledge base: its child process, client, config overlay and committer. */
export class WikiInstance {
  /** The TW child process this knowledge base runs on its own loopback port. */
  readonly server: WikiServer
  /** This wiki's own `$:/plugins/dsh-tiddlywiki/config` overlay. */
  readonly config: ConfigStore

  private entryValue: WikiEntry
  private wikiPath: string
  private clientCache: TiddlyWebClient | undefined
  private clientPort: number | undefined
  private unwatch: (() => void) | undefined
  private disposed = false
  private readonly log: (message: string) => void

  constructor(private readonly options: WikiInstanceOptions) {
    this.entryValue = options.entry
    this.wikiPath = entryPath(options.entry)
    this.log = options.log ?? ((message) => { console.warn('[dsh-tiddlywiki]', message) })
    this.server = new WikiServer({
      wikiRoot: options.entry.root,
      wiki: options.entry.name,
      port: 0,
      username: options.base.auth.username,
      password: options.base.auth.password,
      readyTimeoutMs: options.base.startup.readyTimeoutMs,
    })
    this.config = new ConfigStore({
      note: options.base.note,
      git: options.base.git,
      ui: options.base.ui,
      prompt: options.base.prompt,
      uiLanguage: options.base.uiLanguage,
      bridge: options.base.bridge,
      startup: options.base.startup,
    } satisfies PluginConfigShape)
  }

  /** Registry entry currently served (id/label/flags live here). */
  get entry(): WikiEntry {
    return this.entryValue
  }

  /** Absolute folder of this wiki. */
  get path(): string {
    return this.wikiPath
  }

  /** True once {@link dispose} ran: no path may spawn or start anything after it. */
  get isDisposed(): boolean {
    return this.disposed
  }

  /** Folder key used by the repo-keyed git model (M2). */
  get tiddlersDir(): string {
    return join(this.wikiPath, 'tiddlers')
  }

  /** Effective config = cordis base overlaid with THIS wiki's config tiddler. */
  eff(): PluginConfigShape {
    return this.config.get()
  }

  /**
   * The UI language of THIS wiki (v0.30.6): the same value the TW child gets,
   * exposed so `/status` can drive the CLIENT i18n from one setting.
   */
  uiLanguage(): string {
    const value = this.eff().uiLanguage
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
    return this.options.base.uiLanguage
  }

  /** The note tag new notes get here (config tiddler overrides the base). */
  noteTag(): string {
    const tag = this.eff().note?.tag
    return typeof tag === 'string' && tag.trim().length > 0 ? tag : this.options.base.note.tag
  }

  /**
   * Whether agent-created notes get the automatic workspace marker (v0.24.0):
   * tag `ws/<project>` + field `workspace`. Default ON; an explicit `false` in
   * this wiki's config tiddler wins.
   */
  workspaceMark(): boolean {
    const value = this.eff().note?.workspaceMark
    return typeof value === 'boolean' ? value : this.options.base.note.workspaceMark
  }

  /**
   * Effective clip-bridge config for THIS wiki. Used per request by the shared
   * bridge: enabled/token/tag apply immediately; only the port is fixed at
   * startup (the listener binds once, plugin-wide).
   */
  bridgeConfig(): BridgeConfig {
    const b = this.eff().bridge ?? {}
    const port = typeof b.port === 'number' && Number.isInteger(b.port) && b.port > 0 && b.port < 65536 ? b.port : this.options.base.bridge.port
    const token = typeof b.token === 'string' ? b.token : ''
    const tag = typeof b.tag === 'string' && b.tag.trim().length > 0 ? b.tag.trim() : this.options.base.bridge.tag
    // v0.29.0: `wiki` MUST be carried through. v0.28.8 added the field to
    // BridgeConfig / PluginConfigShape / the settings page and to the
    // startup log, but this re-construction (a hand-written object literal)
    // dropped it — so in multi-wiki installs every clip landed in the DEFAULT
    // wiki and the 「剪藏写入」 selector was decoration. Nothing failed loudly:
    // the value simply never reached `clipTarget()`.
    const wiki = typeof b.wiki === 'string' && b.wiki.trim().length > 0 ? b.wiki.trim() : undefined
    return { enabled: b.enabled === true, port, token, tag, ...(wiki !== undefined ? { wiki } : {}) }
  }

  /**
   * Effective UI flags from a config overlay.
   *
   * STATIC on purpose (v0.28.0): the plugin also needs them when NO wiki is
   * running — a stopped farm must answer the settings page with the cordis base
   * values instead of inventing them, and duplicating this mapping in index.ts
   * is exactly the kind of drift this repo keeps paying for.
   */
  static uiDefaultsFrom(base: WikiInstanceBase, ui: PluginConfigShape['ui'] = {}): UiDefaultsPublic {
    const palette = typeof ui.darkPalette === 'string' && ui.darkPalette.trim().length > 0 ? ui.darkPalette.trim() : DARK_PALETTE_DEFAULT
    const label = typeof ui.sidebarLabel === 'string' && ui.sidebarLabel.trim().length > 0 ? ui.sidebarLabel.trim() : base.ui.sidebarLabel
    const tabLabel = typeof ui.tabLabel === 'string' && ui.tabLabel.trim().length > 0 ? ui.tabLabel.trim() : base.ui.tabLabel
    const quickNoteMode: 'native' | 'card' = ui.quickNoteMode === 'card' ? 'card' : 'native'
    /**
     * 入口行位置（v0.36.2）。非法/缺省值一律回落 `top` —— **绝不**回落 `hidden`：
     * 一个拼错的值不能把入口悄悄删掉。
     */
    const sidebarEntryPosition: 'top' | 'bottom' | 'hidden' =
      ui.sidebarEntryPosition === 'bottom' || ui.sidebarEntryPosition === 'hidden'
        ? ui.sidebarEntryPosition
        : 'top'
    return {
      showQuickNote: ui.showQuickNote !== false,
      showQuickNoteDock: ui.showQuickNoteDock !== false,
      quickNoteMode,
      sidebarLabel: label,
      sidebarEntryPosition,
      showPanelStatus: ui.showPanelStatus !== false,
      showSyncButton: ui.showSyncButton !== false,
      followDshTheme: ui.followDshTheme !== false,
      darkPalette: palette,
      tabLabel,
      showSessionTab: ui.showSessionTab !== false,
      showRightbarTab: ui.showRightbarTab !== false,
    }
  }

  /** Effective UI flags for THIS wiki. */
  uiDefaults(): UiDefaultsPublic {
    return WikiInstance.uiDefaultsFrom(this.options.base, this.eff().ui)
  }

  /** This wiki's send-to-agent switch / shared token. */
  sendToAgent(): { enabled: boolean; token: string } {
    const s2a = this.eff().ui?.sendToAgent ?? {}
    return {
      enabled: s2a.enabled !== false,
      token: typeof s2a.token === 'string' ? s2a.token : '',
    }
  }

  /**
   * Lazy TW client. Rebuilt whenever the bound PORT changes (a crash before
   * readiness makes the child re-probe a free port, so a cached client must not
   * stay pinned to a dead one). Credentials are attached preemptively: with
   * `auth.username` configured the child runs behind `readers`/`writers`, so
   * EVERY request needs Basic auth.
   */
  client(): TiddlyWebClient | undefined {
    const port = this.server.currentPort
    if (port === undefined) return undefined
    if (this.clientCache === undefined || this.clientPort !== port) {
      this.clientCache = new TiddlyWebClient(`http://127.0.0.1:${port}`, {
        username: this.options.base.auth.username,
        password: this.options.base.auth.password,
      })
      this.clientPort = port
    }
    return this.clientCache
  }

  /** Drop the cached client (its cached listing belongs to the old folder). */
  private resetClient(): void {
    this.clientCache = undefined
    this.clientPort = undefined
  }

  /**
   * Point this instance at another folder. THROWS while the child runs — the
   * switch orchestrator stops it first (see host/wiki-switch.ts).
   */
  updateEntry(entry: WikiEntry): void {
    const nextPath = entryPath(entry)
    if (nextPath !== this.wikiPath) {
      this.server.setLocation({ root: entry.root, name: entry.name })
      this.wikiPath = nextPath
      this.resetClient()
    }
    this.entryValue = entry
  }

  /** Re-apply the effective readiness window (next start/restart). */
  applyServerTuning(): void {
    this.server.setReadyTimeout(this.eff().startup?.readyTimeoutMs)
  }

  /**
   * This wiki's same-origin proxy base (`/dsh-tiddlywiki/tw/` or
   * `/dsh-tiddlywiki/tw/<id>/`).
   *
   * v0.33.4: exposed so routes that RE-RUN seeds (the settings page's
   * 「重新初始化」) pass the same value the startup path does. Without it the
   * `tw-web-host` seed wrote the bare legacy base in a multi-wiki install, and
   * that wiki's embedded editor then proxied every API call to the DEFAULT wiki
   * (one wiki's UI over another wiki's data).
   */
  proxyBasePath(): string {
    return this.options.proxyBase?.() ?? TW_PROXY_PATH
  }

  /**
   * Debounced auto-commit touch for this wiki's folder. Routed to the
   * REPOSITORY's committer (several wikis may share one repository).
   */
  touchAutoCommit(): void {
    this.options.touchCommit?.(this.wikiPath)
  }

  /** Flush this wiki's repository commit now (teardown / explicit sync). */
  async flushCommitter(): Promise<void> {
    try { await this.options.flushCommits?.(this.wikiPath) } catch { /* best-effort */ }
  }

  /**
   * Arm the fs watcher for the CURRENT folder.
   *
   * The committer is NOT here any more (v0.28.0): it is per repository, in
   * host/repo-committers.ts, and this watcher only reports "something changed in
   * this wiki's folder" to it.
   */
  setupExtras(): void {
    // `reapplyGitConfig()` can be called twice in a burst (two settings saves);
    // the old watcher must be closed before installing a new one, otherwise the
    // first handle leaks and keeps touching the rebuilt committer.
    this.unwatch?.()
    this.unwatch = watchWiki(this.wikiPath, () => this.touchAutoCommit())
  }

  /** Release the fs watcher (the repository's committer outlives it). */
  async teardownExtras(): Promise<void> {
    try { this.unwatch?.() } catch { /* already closed */ }
    this.unwatch = undefined
  }

  /**
   * Git bootstrap: repo init + initial commit + .gitignore (+ remote/first push).
   * Kept per-wiki in M1; M2 makes it repo-keyed (two wikis may share one repo).
   */
  async bootstrapGit(): Promise<void> {
    const g = this.eff().git ?? {}
    const branch = g.branch ?? this.options.base.git.branch
    const remote = g.remote ?? this.options.base.git.remote
    const isRepo = await this.options.git.isRepo(this.wikiPath)
    if (!isRepo) {
      await this.options.git.init(this.wikiPath, branch)
      await writeGitignore(this.wikiPath)
      await this.options.git.initialCommit(this.wikiPath)
    } else {
      await writeGitignore(this.wikiPath)
    }
    if (remote.trim().length > 0) {
      const ensured = await this.options.git.ensureRemote(this.wikiPath, remote.trim())
      if (ensured.ok) {
        const first = await this.options.git.firstPush(this.wikiPath)
        if (!first.ok) this.log(`first push failed (retry with tiddlywiki_git_sync): ${first.message}`)
      } else {
        this.log(`git remote setup: ${ensured.message}`)
      }
    }
  }

  /**
   * Core-bootstrap this wiki: markdown parser plugin, the core + starter seeds,
   * and the configured UI language.
   *
   * Only `render-route` needs a TW restart (it carries a SERVER route loaded at
   * boot); plain-content seeds must NOT restart, or the syncer's unflushed REST
   * writes would be lost.
   */
  async bootstrapWiki(): Promise<void> {
    const seedClient = this.client()
    if (seedClient === undefined) return
    let pluginAdded = false
    try {
      pluginAdded = await ensurePlugin(this.wikiPath, this.options.twRoot(), MARKDOWN_PLUGIN)
      if (pluginAdded) this.log(`enabled ${MARKDOWN_PLUGIN} for this wiki`)
    } catch (err) {
      this.log(`enabling ${MARKDOWN_PLUGIN}: ${err instanceof Error ? err.message : String(err)}`)
    }
    const seedStartedAt = Date.now()
    const results = await runAllSeeds({
      client: seedClient,
      tools: tiddlywikiToolSummary(),
      // Per-wiki same-origin base: `/tw/<id>/` in multi mode (see the option).
      proxyBase: this.options.proxyBase?.() ?? TW_PROXY_PATH,
    })
    for (const r of results) {
      if (!r.ok) this.log(`seed ${r.id} failed: ${r.error ?? r.detail}`)
    }
    if (needsRestartAfterSeeds(results)) {
      const renderFile = join(this.wikiPath, 'tiddlers', RENDER_PLUGIN_FILE)
      const flushed = await waitForFileWrite(renderFile, 8_000, 150, seedStartedAt)
      if (!flushed) this.log('seeded render plugin file not seen on disk before restart')
      // Drain the rest of the syncer queue as well: a restart that boots from a
      // stale snapshot loses every write still queued (v0.19.0).
      const drained = await flushPendingWrites(seedClient, this.tiddlersDir)
      if (!drained) this.log('seed writes may not have been flushed before restart')
      // v0.29.0: `this.restart()` (drainThenStop) rather than a bare
      // `server.restart()` — see the pluginAdded branch below for why the boot
      // path may no longer contain a single un-drained restart.
      if (!this.disposed) await this.restart()
    } else if (pluginAdded) {
      // tiddlywiki.info is written directly by us (no TW flush to wait for),
      // but TW only loads the plugin at boot. The SEEDS that just ran DID go
      // through TW's REST API, though, so their writes may still sit in the
      // syncer queue — restart via `this.restart()`, which drains first
      // (v0.29.0: this used to be a bare `server.restart()`, i.e. the one
      // restart path outside `drainThenStop()` that rule #1 forbids).
      if (!this.disposed) await this.restart()
    }
    // Apply the configured UI language (e.g. "zh-Hans"): enable the bundled
    // language plugin in tiddlywiki.info.languages + restart once so TW loads
    // it at boot (fully offline — official language packs ship in the pkg).
    const uiLang = this.eff().uiLanguage
    if (typeof uiLang === 'string' && uiLang.trim().length > 0) {
      try {
        const code = uiLang.trim()
        const changed = await ensureLanguage(this.wikiPath, this.options.twRoot(), code)
        // Same drain rule as above (v0.29.0): enabling a language plugin means a
        // restart, and a restart with a non-empty syncer queue loses writes.
        if (changed && !this.disposed) await this.restart()
        // Pin the active language tiddler so TW's UI actually switches.
        // v0.24.2: conditional — an identical body still rewrites
        // `$__language.txt.meta`'s created/modified on EVERY startup, and two
        // machines doing that conflict on every pull.
        const langClient = this.client()
        if (langClient !== undefined) {
          await pinLanguageTiddler(langClient, `$:/languages/${code}`, (message, err) => {
            if (err === undefined) this.log(message)
            else this.log(`pinning $:/language failed: ${err}`)
          }).catch(() => undefined)
        }
      } catch (err) {
        this.log(`applying uiLanguage: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  /** True while the child is serving or still starting (used by farm/UI). */
  isRunning(): boolean {
    const status = this.server.status().status
    return status === 'running' || status === 'starting'
  }

  /**
   * Bring this wiki up: spawn the child, load its config overlay, bootstrap it,
   * then arm the committer + watcher.
   *
   * Disposal-aware: teardown may run while this is awaiting (hot reload / dsh web
   * exit within the first seconds), so the child is stopped rather than orphaned.
   */
  async start(): Promise<void> {
    if (this.disposed) throw new Error(`知识库「${this.entryValue.id}」已卸载，无法启动`)
    try {
      await this.server.start()
      if (this.disposed) {
        // Route the abort through drainStop() too (v0.29.0): the child is fresh
        // here so there is nothing meaningful to flush, but keeping a SINGLE
        // stop path is what lets the guard script assert "no bare stop/restart
        // anywhere in this file" instead of maintaining an allow-list.
        await this.drainStop().catch(() => undefined)
        return
      }
      await this.config.load(this.client())
      this.applyServerTuning()
      await this.bootstrapWiki()
    } finally {
      // Git bootstrap + the committer do NOT depend on the TW child: they must
      // run even when the wiki FAILED to start, so every write is still versioned
      // and a later retry finds a ready repository (pre-v0.28 behaviour, kept
      // when the startup path moved in here).
      if (!this.disposed) {
        try {
          await this.bootstrapGit()
          if (!this.disposed) this.setupExtras()
        } catch (err) {
          this.log(`git bootstrap failed: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }
  }

  /**
   * Drain the syncer queue, then restart the child (ironclad rule #1). Returns
   * whether the store was provably quiescent, so callers can surface an
   * incomplete drain instead of losing writes silently.
   */
  async restart(): Promise<boolean> {
    return drainThenStop({
      client: this.client(),
      tiddlersDir: this.tiddlersDir,
      stop: () => this.server.restart(),
      log: this.log,
    })
  }

  /** Drain the syncer queue, then stop the child. */
  async drainStop(): Promise<boolean> {
    return drainThenStop({
      client: this.client(),
      tiddlersDir: this.tiddlersDir,
      stop: () => this.server.stop(),
      log: this.log,
    })
  }

  /** Drain + stop + release the extras. */
  async stop(): Promise<void> {
    await this.drainStop()
    await this.teardownExtras()
  }

  /**
   * Deterministic teardown. Idempotent: the plugin disposer and a rollback path
   * may both call it.
   *
   * NO FULL DRAIN BY DEFAULT — `stop()` (drain + stop + extras) already ran for
   * the registry/switch paths, and the pre-v0.28 teardown drained nothing.
   *
   * `{ drain: 'quick' }` (v0.36.3) runs a BOUNDED phase-1-only drain
   * (`SHUTDOWN_DRAIN_BUDGET_MS`, ~one probe round-trip) before the commit + kill.
   * That is the shutdown path: DSH caps the whole plugin tree's dispose at **5s**
   * and the full drain's throttle window alone is ≥1.4s per wiki, so a patient
   * drain there is precisely what made every desktop update installation fail
   * (`未能安全停止任务，更新尚未安装`) with more than one knowledge base running.
   * The quick drain still catches what the syncer is willing to write now — the
   * note a human just saved lands in the commit below — while costing ~0.3s.
   */
  async dispose(options: { drain?: 'none' | 'quick'; drainBudgetMs?: number } = {}): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (options.drain === 'quick') {
      await drainThenStop({
        client: this.client(),
        tiddlersDir: this.tiddlersDir,
        // The kill happens at the end of this method (after the commit), so the
        // drain itself has nothing to stop.
        stop: async () => undefined,
        drainTimeoutMs: options.drainBudgetMs ?? SHUTDOWN_DRAIN_BUDGET_MS,
        skipThrottleWait: true,
        log: this.log,
      }).catch(() => false)
    }
    await this.flushCommitter()
    await this.teardownExtras()
    await this.server.stop().catch(() => undefined)
  }

  /** Emergency child kill when the teardown deadline expired (see `shutdown-budget.ts`). */
  forceKill(): void {
    try { this.server.forceKill() } catch { /* already gone */ }
  }
}
